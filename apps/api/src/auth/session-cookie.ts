import type { CookieOptions, Response } from 'express';
import { getEnv } from '../config/env';
import { durationToSeconds } from '../common/utils/duration';

/** httpOnly, SameSite=Lax session cookie (spec §6). Same options for set and clear. */
function baseOptions(): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: getEnv().COOKIE_SECURE, path: '/' };
}

export function setSessionCookie(res: Response, token: string): void {
  const env = getEnv();
  res.cookie(env.COOKIE_NAME, token, {
    ...baseOptions(),
    maxAge: durationToSeconds(env.JWT_EXPIRES_IN) * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(getEnv().COOKIE_NAME, baseOptions());
}
