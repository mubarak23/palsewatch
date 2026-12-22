import { BullModule } from '@nestjs/bullmq';
import { type DynamicModule, Module } from '@nestjs/common';
import { getEnv } from '../config/env';
import { MAINTENANCE_QUEUE, MONITOR_CHECKS_QUEUE, NOTIFICATIONS_QUEUE } from './queues.constants';
import { bullConnection } from './redis-connection';

/** BullMQ root config + queues. The API registers as `producer`, the worker as `worker`. */
@Module({})
export class QueuesModule {
  static forRoot(role: 'producer' | 'worker'): DynamicModule {
    return {
      module: QueuesModule,
      global: true,
      imports: [
        BullModule.forRootAsync({
          useFactory: () => {
            const env = getEnv();
            return { connection: bullConnection(env.REDIS_URL, role), prefix: env.BULLMQ_PREFIX };
          },
        }),
        BullModule.registerQueue(
          { name: MONITOR_CHECKS_QUEUE },
          { name: MAINTENANCE_QUEUE },
          { name: NOTIFICATIONS_QUEUE },
        ),
      ],
      exports: [BullModule],
    };
  }
}
