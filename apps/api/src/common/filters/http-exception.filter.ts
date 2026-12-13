import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import type { ApiErrorBody, ApiErrorDetail } from '@pulsewatch/shared';
import type { Response } from 'express';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Normalizes any thrown value into the API error contract (spec §6.1). */
export function toErrorBody(exception: unknown): ApiErrorBody {
  if (!(exception instanceof HttpException)) {
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: STATUS_CODES[500] ?? 'Internal Server Error',
      message: 'Internal server error',
    };
  }

  const statusCode = exception.getStatus();
  const error = STATUS_CODES[statusCode] ?? 'Error';
  const response = exception.getResponse();

  if (typeof response === 'string') return { statusCode, error, message: response };

  let message = exception.message;
  let details: ApiErrorDetail[] | undefined;
  if (isRecord(response)) {
    const m = response.message;
    if (typeof m === 'string') message = m;
    else if (Array.isArray(m)) message = m.map(String).join('; ');
    if (Array.isArray(response.details)) details = response.details as ApiErrorDetail[];
  }

  return details ? { statusCode, error, message, details } : { statusCode, error, message };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const body = toErrorBody(exception);
    if (body.statusCode >= 500) {
      this.logger.error(
        exception instanceof Error ? (exception.stack ?? exception.message) : exception,
      );
    }
    if (res.headersSent) return;
    res.status(body.statusCode).json(body);
  }
}
