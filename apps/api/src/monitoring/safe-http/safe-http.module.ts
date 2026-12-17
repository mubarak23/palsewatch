import { Module } from '@nestjs/common';
import { resolveWithDns } from './guard';
import { SafeHttpClient } from './safe-http-client.service';
import { RESOLVE_HOST, TargetGuardService } from './target-guard.service';

@Module({
  providers: [
    { provide: RESOLVE_HOST, useValue: resolveWithDns },
    TargetGuardService,
    SafeHttpClient,
  ],
  exports: [TargetGuardService, SafeHttpClient],
})
export class SafeHttpModule {}
