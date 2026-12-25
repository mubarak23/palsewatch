import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthResponse, UserDto } from '@pulsewatch/shared';
import type { Response } from 'express';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { AUTH_LIMIT, MINUTE_MS } from '../common/throttle/throttle';
import { AuthService } from './auth.service';
import {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  UpdateMeDto,
  UpdateProfileDto,
} from './dto/auth.dto';
import { clearSessionCookie, setSessionCookie } from './session-cookie';

/** Spec §6.1: 10/min on auth endpoints. `GET /auth/me` keeps the global limit (it runs on every page load). */
const AuthThrottle = () => Throttle({ default: { limit: AUTH_LIMIT, ttl: MINUTE_MS } });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @AuthThrottle()
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { token, body } = await this.auth.register(dto);
    setSessionCookie(res, token);
    return body;
  }

  @Public()
  @AuthThrottle()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { token, body } = await this.auth.login(dto);
    setSessionCookie(res, token);
    return body;
  }

  @Public()
  @AuthThrottle()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Res({ passthrough: true }) res: Response): void {
    clearSessionCookie(res);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<AuthResponse> {
    return this.auth.me(user);
  }

  @AuthThrottle()
  @Patch('me')
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto): Promise<UserDto> {
    return this.auth.updateMe(user, dto);
  }

  /** Renames the signed-in user. Returns the updated user. Stub: 501 until implemented. */
  @AuthThrottle()
  @Patch('me/profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto): Promise<UserDto> {
    return this.auth.updateProfile(user, dto);
  }

  /** Changes the signed-in user's password. Returns the user; the session stays valid. */
  @AuthThrottle()
  @Patch('me/password')
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto): Promise<UserDto> {
    return this.auth.changePassword(user, dto);
  }
}
