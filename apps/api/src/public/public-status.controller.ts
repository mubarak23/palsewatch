import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { PublicStatusDto } from '@pulsewatch/shared';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { PublicStatusService } from './public-status.service';
import { STATUS_CACHE_TTL_SECONDS } from './status-page-cache';

/** Spec §6.8: the public status page data. No auth; never exposes URLs, headers or ids. */
@Controller('public')
export class PublicStatusController {
  constructor(private readonly status: PublicStatusService) {}

  @Public()
  @Get('status/:slug')
  async get(
    @Param('slug') slug: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicStatusDto> {
    const body = await this.status.get(slug);
    if (!body) throw new NotFoundException('Status page not found');
    res.setHeader('Cache-Control', `public, max-age=${STATUS_CACHE_TTL_SECONDS}`);
    return body;
  }
}
