import { CheckResult } from '@pulsewatch/shared';
import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';

/** `GET /monitors/:id/checks?page&limit&result&from&to` (spec §6.3). */
export class ChecksQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(CheckResult)
  result?: CheckResult;

  /** Inclusive lower bound on checked_at (ISO-8601). */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'from must be an ISO-8601 date' })
  from?: Date;

  /** Inclusive upper bound on checked_at (ISO-8601). */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'to must be an ISO-8601 date' })
  to?: Date;
}
