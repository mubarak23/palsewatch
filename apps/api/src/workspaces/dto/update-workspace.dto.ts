import type { UpdateWorkspaceInput } from '@pulsewatch/shared';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/dto/transforms';

export class UpdateWorkspaceDto implements UpdateWorkspaceInput {
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsBoolean()
  statusPageEnabled?: boolean;
}
