import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type AlertChannelDto,
  AlertChannelType,
  type AlertDeliveryDto,
  AlertEvent,
  DeliveryStatus,
  MAX_ALERT_CHANNELS_PER_WORKSPACE,
  type Paginated,
} from '@pulsewatch/shared';
import type { Queue } from 'bullmq';
import { isEmail } from 'class-validator';
import type Redis from 'ioredis';
import { Repository } from 'typeorm';
import { offsetOf, paginated } from '../common/dto/pagination.dto';
import { withTimeout } from '../common/utils/with-timeout';
import { getEnv } from '../config/env';
import { AlertChannel, AlertDelivery } from '../database/entities';
import { ALL_ALERT_EVENTS } from '../database/entities/alert-channel.entity';
import { BLOCKED_TARGET_MESSAGE, UNRESOLVABLE_HOST_MESSAGE } from '../monitors/monitors.service';
import { BlockedTargetError, TargetResolutionError } from '../monitoring/safe-http/guard';
import { TargetGuardService } from '../monitoring/safe-http/target-guard.service';
import { enqueueDeliveries } from '../notifications/alert-outbox';
import { type DeliverJobData, NOTIFICATIONS_QUEUE } from '../queues/queues.constants';
import { REDIS } from '../redis/redis.module';
import type {
  CreateAlertChannelDto,
  DeliveriesQueryDto,
  UpdateAlertChannelDto,
} from './alert-channel.dto';

export const TEST_SEND_LIMIT = 5; // per channel per minute
const QUEUE_TIMEOUT_MS = 2000;

const toChannelDto = (c: AlertChannel): AlertChannelDto => ({
  id: c.id,
  type: c.type,
  name: c.name,
  destination: c.destination,
  events: c.events,
  enabled: c.enabled,
  lastDeliveryStatus: c.lastDeliveryStatus,
  lastDeliveryAt: c.lastDeliveryAt?.toISOString() ?? null,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

const toDeliveryDto = (d: AlertDelivery): AlertDeliveryDto => ({
  id: d.id,
  channelId: d.channelId,
  incidentId: d.incidentId,
  monitorId: d.monitorId,
  event: d.event,
  isTest: d.isTest,
  status: d.status,
  attempts: d.attempts,
  responseCode: d.responseCode,
  error: d.error,
  createdAt: d.createdAt.toISOString(),
  deliveredAt: d.deliveredAt?.toISOString() ?? null,
});

const invalid = (field: string, message: string) =>
  new BadRequestException({ message: 'Validation failed', details: [{ field, message }] });

/** Alert channels, test sends and delivery history (spec §6.6). */
@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  constructor(
    @InjectRepository(AlertChannel) private readonly channels: Repository<AlertChannel>,
    @InjectRepository(AlertDelivery) private readonly deliveries: Repository<AlertDelivery>,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue<DeliverJobData>,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly targetGuard: TargetGuardService,
  ) {}

  /** Not paginated: at most 20 per workspace. Oldest first. */
  async list(workspaceId: string): Promise<AlertChannelDto[]> {
    const rows = await this.channels.find({
      where: { workspaceId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return rows.map(toChannelDto);
  }

  async create(workspaceId: string, dto: CreateAlertChannelDto): Promise<AlertChannelDto> {
    if ((await this.channels.countBy({ workspaceId })) >= MAX_ALERT_CHANNELS_PER_WORKSPACE) {
      throw new BadRequestException(
        `A workspace can have at most ${MAX_ALERT_CHANNELS_PER_WORKSPACE} channels`,
      );
    }
    const destination = await this.validDestination(dto.type, dto.destination);
    const saved = await this.channels.save(
      this.channels.create({
        workspaceId,
        type: dto.type,
        name: dto.name,
        destination,
        events: dto.events ?? [...ALL_ALERT_EVENTS],
        enabled: dto.enabled ?? true,
      }),
    );
    return toChannelDto(saved);
  }

  async update(
    workspaceId: string,
    id: string,
    dto: UpdateAlertChannelDto,
  ): Promise<AlertChannelDto> {
    const channel = await this.find(workspaceId, id);
    if (dto.destination !== undefined && dto.destination !== channel.destination) {
      channel.destination = await this.validDestination(channel.type, dto.destination);
    }
    if (dto.name !== undefined) channel.name = dto.name;
    if (dto.events !== undefined) channel.events = dto.events;
    if (dto.enabled !== undefined) channel.enabled = dto.enabled;
    return toChannelDto(await this.channels.save(channel));
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    const channel = await this.find(workspaceId, id);
    await this.channels.delete(channel.id); // deliveries cascade
  }

  /**
   * Queues a test notification with sample data (202). Sent even when the channel is
   * disabled or unsubscribed. Limited to TEST_SEND_LIMIT per channel per minute.
   */
  async test(workspaceId: string, id: string): Promise<{ queued: true }> {
    const channel = await this.find(workspaceId, id);
    try {
      const key = `rl:alert-test:${id}:${Math.floor(Date.now() / 60_000)}`;
      const count = await withTimeout(
        this.redis.multi().incr(key).expire(key, 60).exec(),
        QUEUE_TIMEOUT_MS,
        'alert test rate limit',
      );
      if (Number(count?.[0]?.[1] ?? 0) > TEST_SEND_LIMIT) {
        throw new HttpException(
          'Too many test notifications for this channel, try again in a minute',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.error({ channelId: id, err }, 'Alert test rate limit unavailable');
      throw new ServiceUnavailableException('Could not queue the test, try again shortly');
    }

    const event = channel.events.includes(AlertEvent.MONITOR_DOWN)
      ? AlertEvent.MONITOR_DOWN
      : (channel.events[0] ?? AlertEvent.MONITOR_DOWN);
    const delivery = await this.deliveries.save(
      this.deliveries.create({
        channelId: channel.id,
        incidentId: null,
        event,
        isTest: true,
        status: DeliveryStatus.PENDING,
        attempts: 0,
      }),
    );
    try {
      await withTimeout(
        enqueueDeliveries(this.queue, [delivery.id], getEnv().ALERT_RETRY_DELAY_MS),
        QUEUE_TIMEOUT_MS,
        'alert test enqueue',
      );
    } catch (err) {
      this.logger.error({ channelId: id, err }, 'Could not queue a test notification');
      await this.deliveries.delete(delivery.id);
      throw new ServiceUnavailableException('Could not queue the test, try again shortly');
    }
    return { queued: true };
  }

  /** Newest first. */
  async listDeliveries(
    workspaceId: string,
    id: string,
    q: DeliveriesQueryDto,
  ): Promise<Paginated<AlertDeliveryDto>> {
    await this.find(workspaceId, id);
    const [rows, total] = await this.deliveries.findAndCount({
      where: { channelId: id },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: offsetOf(q.page, q.limit),
      take: q.limit,
    });
    return paginated(rows.map(toDeliveryDto), total, q.page, q.limit);
  }

  /** 404 for unknown channels and for another workspace's. */
  private async find(workspaceId: string, id: string): Promise<AlertChannel> {
    const channel = await this.channels.findOneBy({ id, workspaceId });
    if (!channel) throw new NotFoundException('Alert channel not found');
    return channel;
  }

  /** EMAIL → a valid address (lowercased). WEBHOOK → https URL passing the SSRF pre-check. */
  private async validDestination(type: AlertChannelType, raw: string): Promise<string> {
    const value = raw.trim();
    if (type === AlertChannelType.EMAIL) {
      const email = value.toLowerCase();
      if (email.length > 255 || !isEmail(email)) {
        throw invalid('destination', 'Enter a valid email address');
      }
      return email;
    }

    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw invalid('destination', 'Enter a valid URL');
    }
    if (url.protocol !== 'https:') throw invalid('destination', 'Webhook URL must use https://');
    try {
      await this.targetGuard.check(value);
    } catch (err) {
      if (err instanceof BlockedTargetError) {
        throw new UnprocessableEntityException({
          message: BLOCKED_TARGET_MESSAGE,
          details: [{ field: 'destination', message: BLOCKED_TARGET_MESSAGE }],
        });
      }
      if (err instanceof TargetResolutionError) {
        throw invalid('destination', UNRESOLVABLE_HOST_MESSAGE);
      }
      throw err;
    }
    return value;
  }
}
