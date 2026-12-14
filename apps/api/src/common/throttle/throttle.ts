import { type ExecutionContext, Inject, Injectable, Module } from '@nestjs/common';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  ThrottlerModule,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthUser } from '../auth-user';

/** Toggle for rate limiting; integration tests override it to `{ enabled: false }`. */
export const THROTTLE_CONFIG = Symbol('THROTTLE_CONFIG');
export interface ThrottleConfig {
  enabled: boolean;
}

export const MINUTE_MS = 60_000;
/** Spec §6.1: 300/min per user globally. Stricter per-route limits use `@Throttle`. */
export const GLOBAL_LIMIT = 300;
export const AUTH_LIMIT = 10;

/** Tracks authenticated requests by user id and anonymous ones by client IP. */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    @Inject(THROTTLE_CONFIG) private readonly config: ThrottleConfig,
  ) {
    super(options, storage, reflector);
  }

  protected override async shouldSkip(ctx: ExecutionContext): Promise<boolean> {
    return !this.config.enabled || super.shouldSkip(ctx);
  }

  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const r = req as unknown as Request & { user?: AuthUser };
    return r.user ? `user:${r.user.userId}` : `ip:${r.ip ?? 'unknown'}`;
  }
}

@Module({
  imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: MINUTE_MS, limit: GLOBAL_LIMIT }])],
  providers: [{ provide: THROTTLE_CONFIG, useValue: { enabled: true } satisfies ThrottleConfig }],
  exports: [ThrottlerModule, THROTTLE_CONFIG],
})
export class AppThrottlerModule {}
