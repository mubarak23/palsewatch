import { OmitType, PartialType } from '@nestjs/mapped-types';
import {
  AlertChannelType,
  AlertEvent,
  type CreateAlertChannelInput,
  type UpdateAlertChannelInput,
} from '@pulsewatch/shared';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { Trim } from '../common/dto/transforms';

/**
 * Body of `POST /alerts/channels` (spec §6.6). The destination's format depends on `type`
 * and is checked in AlertsService (email address, or https URL that passes the SSRF guard).
 */
export class CreateAlertChannelDto {
  @IsEnum(AlertChannelType)
  type!: AlertChannelType;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(100)
  name!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Destination is required' })
  @MaxLength(2048)
  destination!: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Select at least one event' })
  @ArrayUnique()
  @IsEnum(AlertEvent, { each: true })
  events?: AlertEvent[];

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

/** `PATCH /alerts/channels/:id`: anything but the type. */
export class UpdateAlertChannelDto extends PartialType(
  OmitType(CreateAlertChannelDto, ['type'] as const),
) {}

export class DeliveriesQueryDto extends PaginationQueryDto {}

// Keep the DTOs in step with the shared (web) schemas.
const _create: CreateAlertChannelInput extends Partial<CreateAlertChannelDto> ? true : false = true;
const _update: UpdateAlertChannelInput extends UpdateAlertChannelDto ? true : false = true;
void _create;
void _update;
