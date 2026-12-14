import { Inject, Injectable } from '@nestjs/common';
import { getEnv } from '../../config/env';
import { type CheckedTarget, checkTarget, type ResolveHost } from './guard';

/** DNS resolver token; integration tests replace it with a fake (no network). */
export const RESOLVE_HOST = Symbol('RESOLVE_HOST');

@Injectable()
export class TargetGuardService {
  private readonly allowPrivate = getEnv().ALLOW_PRIVATE_TARGETS;

  constructor(@Inject(RESOLVE_HOST) private readonly resolve: ResolveHost) {}

  /** Throws BlockedTargetError or TargetResolutionError. */
  check(url: string): Promise<CheckedTarget> {
    return checkTarget(url, { allowPrivate: this.allowPrivate, resolve: this.resolve });
  }
}
