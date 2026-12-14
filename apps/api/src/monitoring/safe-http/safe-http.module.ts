import { Module } from '@nestjs/common';
import { resolveWithDns } from './guard';
import { RESOLVE_HOST, TargetGuardService } from './target-guard.service';

@Module({
  providers: [{ provide: RESOLVE_HOST, useValue: resolveWithDns }, TargetGuardService],
  exports: [TargetGuardService],
})
export class SafeHttpModule {}
