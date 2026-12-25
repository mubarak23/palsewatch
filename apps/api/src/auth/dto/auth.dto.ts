import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  UpdateMeInput,
  UpdateProfileInput,
} from '@pulsewatch/shared';
import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail, Trim } from '../../common/dto/transforms';
import { IsPassword } from './password';

export class RegisterDto implements RegisterInput {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(100)
  name!: string;

  @NormalizeEmail()
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email!: string;

  @IsPassword()
  password!: string;
}

export class LoginDto implements LoginInput {
  @NormalizeEmail()
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email!: string;

  @IsString()
  @IsNotEmpty({ message: 'Password is required' })
  @MaxLength(128)
  password!: string;
}

export class UpdateMeDto implements UpdateMeInput {
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword?: string;

  @IsOptional()
  @IsPassword()
  newPassword?: string;
}

/** Body of `PATCH /auth/me/profile`. */
export class UpdateProfileDto implements UpdateProfileInput {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(100)
  name!: string;
}

/** Body of `PATCH /auth/me/password`. */
export class ChangePasswordDto implements ChangePasswordInput {
  @IsString()
  @IsNotEmpty({ message: 'Current password is required' })
  @MaxLength(128)
  currentPassword!: string;

  @IsPassword()
  newPassword!: string;
}
