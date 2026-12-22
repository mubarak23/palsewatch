import { DASHBOARD_RANGES, type DashboardRange } from '@pulsewatch/shared';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const DASHBOARD_MAX_LIMIT = 50;

export class DashboardRangeQueryDto {
  @IsOptional()
  @IsIn(DASHBOARD_RANGES)
  range: DashboardRange = '24h';
}

export class RecentIncidentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(DASHBOARD_MAX_LIMIT)
  limit = 5;
}

export class LatestChecksQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(DASHBOARD_MAX_LIMIT)
  limit = 10;
}
