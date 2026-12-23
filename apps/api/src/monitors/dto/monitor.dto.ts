import { PartialType } from '@nestjs/mapped-types';
import {
  type CreateMonitorInput,
  MONITOR_LIMITS,
  MONITOR_METHODS,
  type MonitorListQuery,
  type MonitorMethod,
  type MonitorSort,
  MonitorStatus,
} from '@pulsewatch/shared';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { Trim } from '../../common/dto/transforms';
import { IsHttpUrl, IsMonitorHeaders, IsMonitorInterval } from './validators';

export const URL_MESSAGE = 'url must be a valid http(s) URL';

/** Body of `POST /monitors` (spec §6.3). Limits come from `@pulsewatch/shared`. */
export class CreateMonitorDto implements CreateMonitorInput {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(MONITOR_LIMITS.nameMax)
  name!: string;

  @Trim()
  @IsString({ message: URL_MESSAGE })
  @MaxLength(MONITOR_LIMITS.urlMax)
  // Syntax only (400). Private/blocked targets are rejected by the SSRF guard (422).
  @IsHttpUrl({ message: URL_MESSAGE })
  url!: string;

  @IsOptional()
  @IsIn(MONITOR_METHODS)
  method?: MonitorMethod;

  @IsOptional()
  @IsMonitorInterval()
  intervalSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(MONITOR_LIMITS.timeoutMinMs)
  @Max(MONITOR_LIMITS.timeoutMaxMs)
  timeoutMs?: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatus?: number;

  /** `null` clears it; empty strings are stored as null. */
  @IsOptional()
  @IsString()
  @MaxLength(MONITOR_LIMITS.bodyContainsMax)
  expectedBodyContains?: string | null;

  /** POST only; stored as null for other methods. `null` or an empty string clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(MONITOR_LIMITS.requestBodyMax)
  requestBody?: string | null;

  @IsOptional()
  @IsMonitorHeaders()
  headers?: Record<string, string>;

  @IsOptional()
  @IsBoolean()
  alertsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  showOnStatusPage?: boolean;
}

export class UpdateMonitorDto extends PartialType(CreateMonitorDto) {}

export const MONITOR_SORT_FIELDS = [
  'name',
  'status',
  'lastCheckedAt',
  'responseTimeMs',
  'uptime24h',
] as const;
export const MONITOR_SORTS = MONITOR_SORT_FIELDS.flatMap((f) => [f, `-${f}`]) as MonitorSort[];

export class ListMonitorsQueryDto extends PaginationQueryDto implements MonitorListQuery {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsEnum(MonitorStatus)
  status?: MonitorStatus;

  @IsOptional()
  @IsIn(MONITOR_SORTS, { message: `sort must be one of ${MONITOR_SORTS.join(', ')}` })
  sort?: MonitorSort;
}
