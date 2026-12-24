import { Injectable } from '@nestjs/common';
import { TargetGuardService } from '../safe-http/target-guard.service';
import { readCertificateExpiry } from './cert-reader';

/** Reads certificate expiry through the configured SSRF guard. Tests replace this provider. */
@Injectable()
export class SslCertReader {
  constructor(private readonly guard: TargetGuardService) {}

  read(url: string): Promise<Date> {
    return readCertificateExpiry(url, { guard: (u) => this.guard.check(u) });
  }
}
