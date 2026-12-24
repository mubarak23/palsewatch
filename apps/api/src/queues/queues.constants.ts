/** Queue and job names (spec §7.1). */
export const MONITOR_CHECKS_QUEUE = 'monitor-checks';
export const MAINTENANCE_QUEUE = 'maintenance';
export const NOTIFICATIONS_QUEUE = 'notifications';

export const CHECK_JOB = 'check';
export const RECONCILE_JOB = 'reconcile-schedulers';
export const PURGE_JOB = 'purge-checks';
export const SSL_SCAN_JOB = 'ssl-scan';
export const DELIVER_JOB = 'deliver';

/** One alert_deliveries row to send (spec §7.1 lists channel/event/incident; see DECISIONS). */
export interface DeliverJobData {
  deliveryId: string;
}

/** 5 attempts with exponential backoff (spec §7.1); the job id is the delivery id. */
export const deliverJobOptions = (retryDelayMs: number) => ({
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: retryDelayMs },
  removeOnComplete: 1000,
  removeOnFail: 5000,
});

/** `ssl-scan` (spec §7.4): every https monitor, or one (after create or a URL change). */
export interface SslScanJobData {
  monitorId?: string;
}

export interface CheckJobData {
  monitorId: string;
}

/** Checks are never retried: a failed check is a valid result, not a job error. */
export const CHECK_JOB_OPTIONS = { removeOnComplete: 1000, removeOnFail: 5000, attempts: 1 };

export const schedulerId = (monitorId: string) => `monitor:${monitorId}`;
export const monitorIdFromSchedulerId = (key: string) =>
  key.startsWith('monitor:') ? key.slice('monitor:'.length) : null;
