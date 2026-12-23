import {
  type CreateMonitorInput,
  FORBIDDEN_MONITOR_HEADERS,
  httpUrlSchema,
  MONITOR_INTERVALS,
  MONITOR_LIMITS,
  MONITOR_METHODS,
  methodHasBody,
  type MonitorDto,
} from '@pulsewatch/shared';
import { z } from 'zod';

export const INTERVAL_OPTIONS: { value: string; label: string }[] = [
  { value: '30', label: 'Every 30 seconds' },
  { value: '60', label: 'Every minute' },
  { value: '300', label: 'Every 5 minutes' },
  { value: '600', label: 'Every 10 minutes' },
  { value: '1800', label: 'Every 30 minutes' },
  { value: '3600', label: 'Every hour' },
  { value: '86400', label: 'Every 24 hours' },
];

const intInRange = (v: string, min: number, max: number) =>
  /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;

const timeoutMinS = MONITOR_LIMITS.timeoutMinMs / 1000;
const timeoutMaxS = MONITOR_LIMITS.timeoutMaxMs / 1000;

/**
 * Form-shaped mirror of `createMonitorSchema`: numbers are strings (inputs/selects), timeout is
 * in seconds, headers are key/value rows. `toMonitorPayload` converts to the API DTO.
 */
export const monitorFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(MONITOR_LIMITS.nameMax),
  url: httpUrlSchema,
  method: z.enum(MONITOR_METHODS),
  intervalSeconds: z
    .string()
    .refine(
      (v) => (MONITOR_INTERVALS as readonly number[]).includes(Number(v)),
      'Choose an interval',
    ),
  timeoutSeconds: z
    .string()
    .refine(
      (v) => intInRange(v, timeoutMinS, timeoutMaxS),
      `Timeout must be between ${timeoutMinS} and ${timeoutMaxS} seconds`,
    ),
  expectedStatus: z
    .string()
    .refine((v) => intInRange(v, 100, 599), 'Expected status must be between 100 and 599'),
  expectedBodyContains: z.string().max(MONITOR_LIMITS.bodyContainsMax),
  requestBody: z
    .string()
    .max(
      MONITOR_LIMITS.requestBodyMax,
      `Request body must be at most ${MONITOR_LIMITS.requestBodyMax.toLocaleString('en-US')} characters`,
    ),
  headers: z
    .array(z.object({ key: z.string().trim().max(100), value: z.string().max(1000) }))
    .max(MONITOR_LIMITS.maxHeaders, `At most ${MONITOR_LIMITS.maxHeaders} headers`)
    .superRefine((rows, ctx) => {
      const seen = new Set<string>();
      rows.forEach((row, i) => {
        const key = row.key.toLowerCase();
        if (!key) {
          if (row.value)
            ctx.addIssue({ code: 'custom', path: [i, 'key'], message: 'Header name is required' });
          return;
        }
        if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(row.key)) {
          ctx.addIssue({ code: 'custom', path: [i, 'key'], message: 'Invalid header name' });
        } else if ((FORBIDDEN_MONITOR_HEADERS as readonly string[]).includes(key)) {
          ctx.addIssue({ code: 'custom', path: [i, 'key'], message: `${row.key} cannot be set` });
        } else if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', path: [i, 'key'], message: 'Duplicate header' });
        }
        seen.add(key);
      });
    }),
  alertsEnabled: z.boolean(),
  showOnStatusPage: z.boolean(),
});

export type MonitorFormValues = z.infer<typeof monitorFormSchema>;

export const EMPTY_MONITOR_FORM: MonitorFormValues = {
  name: '',
  url: '',
  method: 'GET',
  intervalSeconds: String(MONITOR_LIMITS.defaultIntervalSeconds),
  timeoutSeconds: String(MONITOR_LIMITS.defaultTimeoutMs / 1000),
  expectedStatus: String(MONITOR_LIMITS.defaultExpectedStatus),
  expectedBodyContains: '',
  requestBody: '',
  headers: [],
  alertsEnabled: true,
  showOnStatusPage: true,
};

export function monitorToFormValues(m: MonitorDto): MonitorFormValues {
  return {
    name: m.name,
    url: m.url,
    method: m.method,
    intervalSeconds: String(m.intervalSeconds),
    timeoutSeconds: String(Math.round(m.timeoutMs / 1000)),
    expectedStatus: String(m.expectedStatus),
    expectedBodyContains: m.expectedBodyContains ?? '',
    requestBody: m.requestBody ?? '',
    headers: Object.entries(m.headers).map(([key, value]) => ({ key, value })),
    alertsEnabled: m.alertsEnabled,
    showOnStatusPage: m.showOnStatusPage,
  };
}

export function toMonitorPayload(v: MonitorFormValues): CreateMonitorInput {
  return {
    name: v.name.trim(),
    url: v.url.trim(),
    method: v.method,
    intervalSeconds: Number(v.intervalSeconds),
    timeoutMs: Number(v.timeoutSeconds) * 1000,
    expectedStatus: Number(v.expectedStatus),
    expectedBodyContains: v.expectedBodyContains.trim() || null,
    // Only POST sends a body; the API also drops it for other methods.
    requestBody: methodHasBody(v.method) ? v.requestBody || null : null,
    headers: Object.fromEntries(
      v.headers.filter((h) => h.key.trim()).map((h) => [h.key.trim(), h.value]),
    ),
    alertsEnabled: v.alertsEnabled,
    showOnStatusPage: v.showOnStatusPage,
  };
}

/** API field (DTO) → form field, for mapping 400 validation details. */
export const API_TO_FORM_FIELD: Record<string, keyof MonitorFormValues> = {
  name: 'name',
  url: 'url',
  method: 'method',
  intervalSeconds: 'intervalSeconds',
  timeoutMs: 'timeoutSeconds',
  expectedStatus: 'expectedStatus',
  expectedBodyContains: 'expectedBodyContains',
  requestBody: 'requestBody',
  headers: 'headers',
};
