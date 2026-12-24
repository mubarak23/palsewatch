import { z } from 'zod';

export const MONITOR_INTERVALS = [30, 60, 300, 600, 1800, 3600, 86400] as const;
export type MonitorInterval = (typeof MONITOR_INTERVALS)[number];

export const MONITOR_METHODS = ['GET', 'HEAD', 'POST'] as const;
export type MonitorMethod = (typeof MONITOR_METHODS)[number];

/** Methods that send a request body (only POST for now). */
export const methodHasBody = (method: MonitorMethod | undefined): boolean => method === 'POST';

export const MONITOR_LIMITS = {
  nameMax: 100,
  urlMax: 2048,
  timeoutMinMs: 1000,
  timeoutMaxMs: 30000,
  defaultTimeoutMs: 10000,
  defaultIntervalSeconds: 60,
  defaultExpectedStatus: 200,
  bodyContainsMax: 200,
  requestBodyMax: 10_000,
  maxHeaders: 10,
} as const;

/** Headers users may not set on a monitor request. Compared case-insensitively. */
/** Headers a monitor may not set: the client manages them (and undici rejects some outright). */
export const FORBIDDEN_MONITOR_HEADERS = [
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'keep-alive',
  'te',
] as const;

export const httpUrlSchema = z
  .string()
  .trim()
  .max(MONITOR_LIMITS.urlMax)
  .url('Enter a valid URL')
  .refine((v) => /^https?:\/\//i.test(v), 'URL must start with http:// or https://');

export const monitorHeadersSchema = z
  .record(z.string().min(1).max(100), z.string().max(1000))
  .refine((h) => Object.keys(h).length <= MONITOR_LIMITS.maxHeaders, {
    message: `At most ${MONITOR_LIMITS.maxHeaders} headers are allowed`,
  })
  .refine(
    (h) =>
      Object.keys(h).every(
        (k) => !(FORBIDDEN_MONITOR_HEADERS as readonly string[]).includes(k.toLowerCase()),
      ),
    { message: 'Host, Content-Length and connection headers cannot be set' },
  );

export const createMonitorSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(MONITOR_LIMITS.nameMax),
  url: httpUrlSchema,
  method: z.enum(MONITOR_METHODS).default('GET'),
  intervalSeconds: z
    .number()
    .int()
    .refine((v) => (MONITOR_INTERVALS as readonly number[]).includes(v), 'Invalid interval')
    .default(MONITOR_LIMITS.defaultIntervalSeconds),
  timeoutMs: z
    .number()
    .int()
    .min(MONITOR_LIMITS.timeoutMinMs)
    .max(MONITOR_LIMITS.timeoutMaxMs)
    .default(MONITOR_LIMITS.defaultTimeoutMs),
  expectedStatus: z.number().int().min(100).max(599).default(MONITOR_LIMITS.defaultExpectedStatus),
  expectedBodyContains: z.string().max(MONITOR_LIMITS.bodyContainsMax).nullable().optional(),
  /** Sent with POST checks; ignored (stored as null) for GET and HEAD. */
  requestBody: z.string().max(MONITOR_LIMITS.requestBodyMax).nullable().optional(),
  headers: monitorHeadersSchema.default({}),
  alertsEnabled: z.boolean().default(true),
  showOnStatusPage: z.boolean().default(true),
});
export type CreateMonitorInput = z.input<typeof createMonitorSchema>;
export type CreateMonitorParsed = z.output<typeof createMonitorSchema>;

export const updateMonitorSchema = createMonitorSchema.partial();
export type UpdateMonitorInput = z.input<typeof updateMonitorSchema>;
