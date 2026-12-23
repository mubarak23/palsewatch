import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { getEnv } from '../../config/env';
import type { AuthUser, JwtPayload } from '../auth-user';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Global guard: every route needs a valid session cookie unless marked `@Public()`.
 * On public routes a valid cookie still populates `req.user` (used for throttling).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly cookieName = getEnv().COOKIE_NAME;

  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = await this.verify(req);
    if (user) req.user = user;
    if (isPublic || user) return true;
    throw new UnauthorizedException('Not authenticated');
  }

  private async verify(req: Request): Promise<AuthUser | null> {
    const cookies = req.cookies as Record<string, string | undefined> | undefined;
    const token = cookies?.[this.cookieName];
    if (!token) return null;
    try {
      const payload = await this.jwt.verifyAsync<JwtPayload>(token);
      if (typeof payload.sub !== 'string' || typeof payload.workspaceId !== 'string') return null;
      return {
        userId: payload.sub,
        workspaceId: payload.workspaceId,
        expiresAt: typeof payload.exp === 'number' ? payload.exp * 1000 : undefined,
      };
    } catch {
      return null;
    }
  }
}
