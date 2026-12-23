import { Controller, Get, HttpException, HttpStatus, Req, Res } from '@nestjs/common';
import { SSE_SESSION_EXPIRED } from '@pulsewatch/shared';
import type { Request, Response } from 'express';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { EventBus, MAX_STREAMS_PER_USER, sseFrame } from './event-bus.service';

/** Spec §6.7: a comment line every 25 s keeps proxies and load balancers from timing out. */
export const PING_INTERVAL_MS = 25_000;
/** A client this far behind is not reading; drop it instead of buffering without limit. */
const MAX_BUFFERED_BYTES = 1024 * 1024;
/** setTimeout's ceiling (~24.8 days); longer sessions are re-checked when the timer fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;

@Controller('events')
export class EventsController {
  constructor(private readonly bus: EventBus) {}

  /**
   * `GET /api/events/stream`: Server-Sent Events for the caller's workspace, authenticated by
   * the session cookie (global JwtAuthGuard). Closes when the session expires, after sending
   * `session.expired` so the client stops reconnecting.
   */
  @Get('stream')
  stream(@CurrentUser() user: AuthUser, @Req() req: Request, @Res() res: Response): void {
    let closed = false;
    const timers: { ping?: NodeJS.Timeout; expiry?: NodeJS.Timeout } = {};
    let unregister: (() => void) | null = null;

    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(timers.ping);
      clearTimeout(timers.expiry);
      unregister?.();
      if (!res.writableEnded) res.end();
    };
    const write = (chunk: string) => {
      if (closed || res.writableEnded || res.destroyed) return;
      if (res.writableLength > MAX_BUFFERED_BYTES) {
        res.destroy();
        close();
        return;
      }
      res.write(chunk);
    };

    unregister = this.bus.register({
      userId: user.userId,
      workspaceId: user.workspaceId,
      send: write,
      close,
    });
    if (!unregister) {
      throw new HttpException(
        `Too many live connections (max ${MAX_STREAMS_PER_USER}); close another tab`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // nginx: don't buffer
    res.flushHeaders();
    req.socket.setNoDelay(true);
    req.socket.setTimeout(0);
    // First bytes right away, so proxies commit to streaming and EventSource fires `open`.
    write(': connected\n\n');

    timers.ping = setInterval(() => write(': ping\n\n'), PING_INTERVAL_MS);
    const checkExpiry = (expiresAt: number) => {
      const remaining = expiresAt - Date.now();
      if (remaining > 0) {
        timers.expiry = setTimeout(() => checkExpiry(expiresAt), Math.min(remaining, MAX_TIMER_MS));
        return;
      }
      write(sseFrame(SSE_SESSION_EXPIRED, {}));
      close();
    };
    if (user.expiresAt !== undefined) checkExpiry(user.expiresAt);

    req.on('close', close);
    res.on('error', close);
  }
}
