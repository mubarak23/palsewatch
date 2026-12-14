import { FORBIDDEN_MONITOR_HEADERS, MONITOR_INTERVALS, MONITOR_LIMITS } from '@pulsewatch/shared';
import { registerDecorator, type ValidationOptions } from 'class-validator';
import { getEnv } from '../../config/env';

/** RFC 7230 token characters for header names. */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** Monitor headers: plain string map, max 10, no Host/Content-Length, no CR/LF in values. */
export function IsMonitorHeaders(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isMonitorHeaders',
      target: object.constructor,
      propertyName,
      options,
      validator: {
        validate(value: unknown) {
          return headersError(value) === null;
        },
        defaultMessage(args) {
          return headersError(args?.value) ?? 'Invalid headers';
        },
      },
    });
}

export function headersError(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return 'headers must be an object of string values';
  }
  const entries = Object.entries(value);
  if (entries.length > MONITOR_LIMITS.maxHeaders) {
    return `At most ${MONITOR_LIMITS.maxHeaders} headers are allowed`;
  }
  for (const [name, v] of entries) {
    if (!HEADER_NAME.test(name) || name.length > 100) return `Invalid header name: ${name}`;
    if ((FORBIDDEN_MONITOR_HEADERS as readonly string[]).includes(name.toLowerCase())) {
      return 'Host and Content-Length headers cannot be set';
    }
    if (typeof v !== 'string' || v.length > 1000 || /[\r\n\0]/.test(v)) {
      return `Invalid value for header ${name}`;
    }
  }
  return null;
}

/** One of MONITOR_INTERVALS, or (test only) any value >= E2E_MIN_INTERVAL. */
export function IsMonitorInterval(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isMonitorInterval',
      target: object.constructor,
      propertyName,
      options: {
        message: `intervalSeconds must be one of ${MONITOR_INTERVALS.join(', ')}`,
        ...options,
      },
      validator: {
        validate(value: unknown) {
          if (typeof value !== 'number' || !Number.isInteger(value)) return false;
          if ((MONITOR_INTERVALS as readonly number[]).includes(value)) return true;
          const min = getEnv().E2E_MIN_INTERVAL;
          return min !== undefined && value >= min && value <= 3600;
        },
      },
    });
}

/**
 * http(s) URL as parsed by WHATWG `URL` (the same parser the SSRF guard and fetch use), so
 * numeric host forms like `http://2130706433/` reach the guard and get a 422, not a 400.
 */
export function IsHttpUrl(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isHttpUrl',
      target: object.constructor,
      propertyName,
      options,
      validator: {
        validate(value: unknown) {
          if (typeof value !== 'string') return false;
          try {
            const url = new URL(value);
            return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
          } catch {
            return false;
          }
        },
      },
    });
}
