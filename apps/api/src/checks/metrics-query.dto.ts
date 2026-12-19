import { METRICS_RANGES, type MetricsRange } from '@pulsewatch/shared';
import { IsIn, IsOptional } from 'class-validator';

export class MetricsQueryDto {
  @IsOptional()
  @IsIn(METRICS_RANGES)
  range: MetricsRange = '24h';
}
