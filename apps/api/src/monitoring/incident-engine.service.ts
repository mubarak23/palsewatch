import { Injectable } from '@nestjs/common';
import { CheckResult, MonitorStatus } from '@pulsewatch/shared';
import { getEnv } from '../config/env';
import type { Monitor } from '../database/entities';

export interface StatusChange {
  from: MonitorStatus;
  to: MonitorStatus;
}

export interface EngineThresholds {
  failure: number;
  recovery: number;
}

/**
 * Phase 3 stub of the incident engine (spec §9): updates streaks, `firstFailureAt` and the
 * monitor status, but opens/resolves no incidents yet (Phase 5).
 *   FAILURE: DOWN once `failure` consecutive failures are reached (PENDING/UP until then).
 *   SUCCESS: UP immediately, except a DOWN monitor needs `recovery` consecutive successes.
 * Mutates `monitor` in place; returns the status change, if any.
 */
export function applyCheckResult(
  monitor: Pick<
    Monitor,
    'status' | 'consecutiveFailures' | 'consecutiveSuccesses' | 'firstFailureAt'
  >,
  result: CheckResult,
  checkedAt: Date,
  thresholds: EngineThresholds,
): StatusChange | null {
  const from = monitor.status;

  if (result === CheckResult.FAILURE) {
    monitor.consecutiveFailures += 1;
    monitor.consecutiveSuccesses = 0;
    if (monitor.consecutiveFailures === 1) monitor.firstFailureAt = checkedAt;
    if (monitor.consecutiveFailures >= thresholds.failure) monitor.status = MonitorStatus.DOWN;
  } else {
    monitor.consecutiveSuccesses += 1;
    monitor.consecutiveFailures = 0;
    monitor.firstFailureAt = null;
    if (from !== MonitorStatus.DOWN || monitor.consecutiveSuccesses >= thresholds.recovery) {
      monitor.status = MonitorStatus.UP;
    }
  }

  return monitor.status === from ? null : { from, to: monitor.status };
}

@Injectable()
export class IncidentEngine {
  private readonly thresholds: EngineThresholds = {
    failure: getEnv().INCIDENT_FAILURE_THRESHOLD,
    recovery: getEnv().INCIDENT_RECOVERY_THRESHOLD,
  };

  evaluate(monitor: Monitor, result: CheckResult, checkedAt: Date): StatusChange | null {
    // TODO(Phase 5): open/resolve incidents, write incident events, return transitions for alerts.
    return applyCheckResult(monitor, result, checkedAt, this.thresholds);
  }
}
