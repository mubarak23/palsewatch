/** Queue and job names (spec §7.1). */
export const MONITOR_CHECKS_QUEUE = 'monitor-checks';
export const MAINTENANCE_QUEUE = 'maintenance';

export const CHECK_JOB = 'check';
export const RECONCILE_JOB = 'reconcile-schedulers';
export const PURGE_JOB = 'purge-checks';

export interface CheckJobData {
  monitorId: string;
}

/** Checks are never retried: a failed check is a valid result, not a job error. */
export const CHECK_JOB_OPTIONS = { removeOnComplete: 1000, removeOnFail: 5000, attempts: 1 };

export const schedulerId = (monitorId: string) => `monitor:${monitorId}`;
export const monitorIdFromSchedulerId = (key: string) =>
  key.startsWith('monitor:') ? key.slice('monitor:'.length) : null;
