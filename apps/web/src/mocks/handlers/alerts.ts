import {
  AlertChannelType,
  type AlertChannelDto,
  AlertEvent,
  createAlertChannelSchema,
  DeliveryStatus,
  MAX_ALERT_CHANNELS_PER_WORKSPACE,
  updateAlertChannelSchema,
} from '@pulsewatch/shared';
import { http, HttpResponse } from 'msw';
import { db } from '../db';
import { isBlockedTarget } from '../serializers';
import {
  api,
  dataPrelude,
  errorResponse,
  notFound,
  paginate,
  parsePagination,
  readJson,
  validationError,
} from '../utils';

const findChannel = (id: string | readonly string[] | undefined) =>
  db.current.channels.find((c) => c.id === id);

const blockedWebhook = () =>
  errorResponse(422, 'This URL points to a private or disallowed address.', [
    { field: 'destination', message: 'This URL points to a private or disallowed address.' },
  ]);

export const alertHandlers = [
  http.get(api('/alerts/channels'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    return HttpResponse.json(empty ? [] : db.current.channels);
  }),

  http.post(api('/alerts/channels'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;

    const parsed = createAlertChannelSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);
    if (db.current.channels.length >= MAX_ALERT_CHANNELS_PER_WORKSPACE) {
      return errorResponse(
        400,
        `A workspace can have at most ${MAX_ALERT_CHANNELS_PER_WORKSPACE} channels`,
      );
    }
    if (parsed.data.type === AlertChannelType.WEBHOOK && isBlockedTarget(parsed.data.destination)) {
      return blockedWebhook();
    }

    const now = new Date().toISOString();
    const channel: AlertChannelDto = {
      id: crypto.randomUUID(),
      ...parsed.data,
      lastDeliveryStatus: null,
      lastDeliveryAt: null,
      createdAt: now,
      updatedAt: now,
    };
    db.current.channels.push(channel);
    return HttpResponse.json(channel, { status: 201 });
  }),

  http.patch(api('/alerts/channels/:id'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const channel = findChannel(params.id);
    if (!channel) return notFound('Alert channel');

    const parsed = updateAlertChannelSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);
    if (
      parsed.data.destination &&
      channel.type === AlertChannelType.WEBHOOK &&
      isBlockedTarget(parsed.data.destination)
    ) {
      return blockedWebhook();
    }

    const updates = Object.fromEntries(
      Object.entries(parsed.data).filter(([, v]) => v !== undefined),
    );
    Object.assign(channel, updates, { updatedAt: new Date().toISOString() });
    return HttpResponse.json(channel);
  }),

  http.delete(api('/alerts/channels/:id'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const data = db.current;
    if (!findChannel(params.id)) return notFound('Alert channel');
    data.channels = data.channels.filter((c) => c.id !== params.id);
    data.deliveries = data.deliveries.filter((d) => d.channelId !== params.id);
    return new HttpResponse(null, { status: 204 });
  }),

  /** Queues a test notification. Destinations containing "fail" simulate a failed delivery. */
  http.post(api('/alerts/channels/:id/test'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const channel = findChannel(params.id);
    if (!channel) return notFound('Alert channel');

    const failed = channel.destination.includes('fail');
    const now = new Date().toISOString();
    db.current.deliveries.unshift({
      id: crypto.randomUUID(),
      channelId: channel.id,
      incidentId: null,
      monitorId: null,
      event: AlertEvent.MONITOR_DOWN,
      isTest: true,
      status: failed ? DeliveryStatus.FAILED : DeliveryStatus.SENT,
      attempts: failed ? 5 : 1,
      responseCode: channel.type === AlertChannelType.WEBHOOK ? (failed ? 500 : 200) : null,
      error: failed ? 'Webhook responded with 500 Internal Server Error' : null,
      createdAt: now,
      deliveredAt: failed ? null : now,
    });
    channel.lastDeliveryStatus = failed ? DeliveryStatus.FAILED : DeliveryStatus.SENT;
    channel.lastDeliveryAt = now;
    return HttpResponse.json({ queued: true }, { status: 202 });
  }),

  http.get(api('/alerts/channels/:id/deliveries'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    if (!findChannel(params.id)) return notFound('Alert channel');
    const { page, limit } = parsePagination(new URL(request.url));
    const list = empty ? [] : db.current.deliveries.filter((d) => d.channelId === params.id);
    return HttpResponse.json(paginate(list, page, limit));
  }),
];
