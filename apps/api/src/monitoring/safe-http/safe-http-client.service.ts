import { Injectable } from '@nestjs/common';
import { getEnv } from '../../config/env';
import { type CheckOutcome, type CheckRequest, safeHttpCheck } from './client';
import { TargetGuardService } from './target-guard.service';

/** The safe HTTP client configured from env (CHECK_MAX_REDIRECTS, CHECK_MAX_BODY_BYTES). */
@Injectable()
export class SafeHttpClient {
  private readonly env = getEnv();

  constructor(private readonly guard: TargetGuardService) {}

  check(request: CheckRequest): Promise<CheckOutcome> {
    return safeHttpCheck(request, {
      guard: (url) => this.guard.check(url),
      maxRedirects: this.env.CHECK_MAX_REDIRECTS,
      maxBodyBytes: this.env.CHECK_MAX_BODY_BYTES,
    });
  }
}
