import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** Same rules as the shared `passwordSchema`: 8–128 chars, at least one letter and one number. */
export const IsPassword = () =>
  applyDecorators(
    IsString(),
    MinLength(8, { message: 'Password must be at least 8 characters' }),
    MaxLength(128, { message: 'Password must be at most 128 characters' }),
    Matches(/[A-Za-z]/, { message: 'Password must contain at least one letter' }),
    Matches(/[0-9]/, { message: 'Password must contain at least one number' }),
  );
