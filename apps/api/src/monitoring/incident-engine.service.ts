import { Injectable } from '@nestjs/common';
import {
  CheckResult,
  IncidentEventType,
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
} from '@pulsewatch/shared';
import type { EntityManager } from 'typeorm';
import { getEnv } from '../config/env';
import { Incident, IncidentEvent, type Monitor, MonitorCheck } from '../database/entities';

export interface StatusChange {
  from: MonitorStatus;
  to: MonitorStatus;
}

export interface EngineThresholds {
  failure: number;
  recovery: number;
}

/** An open incident older than this is escalated from MINOR to MAJOR (spec §9). */
export const MAJOR_AFTER_MS = 15 * 60_000;

export type EngineMonitor = Pick<
  Monitor,
  'name' | 'status' | 'consecutiveFailures' | 'consecutiveSuccesses' | 'firstFailureAt'
>;
export type OpenIncident = Pick<Incident, 'startedAt' | 'severity'>;

export interface PlannedEvent {
  type: IncidentEventType;
  message: string;
  at: Date;
}

export interface PlannedOpen {
  /** First failure of the streak. */
  startedAt: Date;
  /** The check that reached the failure threshold. */
  confirmedAt: Date;
  failures: number;
  title: string;
}

/** What one check result does to the monitor and its incident. */
export interface EnginePlan {
  statusChange: StatusChange | null;
  /** Open a new incident; the caller looks up its cause and adds `openingEvents`. */
  open: PlannedOpen | null;
  escalate: boolean;
  resolve: { resolvedAt: Date; durationSeconds: number } | null;
  /** Timeline events for the open incident (opening events come from `openingEvents`). */
  events: PlannedEvent[];
}

/** CHECK_FAILED (at the first failure), FAILURE_CONFIRMED and INCIDENT_OPENED. */
export function openingEvents(open: PlannedOpen, cause: string): PlannedEvent[] {
  return [
    { type: IncidentEventType.CHECK_FAILED, message: cause, at: open.startedAt },
    {
      type: IncidentEventType.FAILURE_CONFIRMED,
      message: plural(open.failures, 'failed check'),
      at: open.confirmedAt,
    },
    {
      type: IncidentEventType.INCIDENT_OPENED,
      message: `Incident opened: ${cause}`,
      at: open.confirmedAt,
    },
  ];
}

const plural = (n: number, word: string) => `${n} consecutive ${word}${n === 1 ? '' : 's'}`;

/**
 * Incident engine decision (spec §9), with no I/O. Mutates the monitor's streaks,
 * `firstFailureAt` and status in place and returns what to persist.
 *   FAILURE: an incident opens after `failure` consecutive failures, started at the first
 *            one; an open incident older than 15 min becomes MAJOR.
 *   SUCCESS: with an open incident, the first success adds SERVICE_RECOVERED and
 *            `recovery` consecutive successes resolve it; without one, the monitor is UP.
 * A DOWN monitor without an open incident (left by the Phase 3 stub) opens one on its next
 * failure and goes UP on its next success.
 */
export function planCheckResult(
  monitor: EngineMonitor,
  openIncident: OpenIncident | null,
  result: CheckResult,
  checkedAt: Date,
  thresholds: EngineThresholds,
): EnginePlan {
  const from = monitor.status;
  const plan: EnginePlan = {
    statusChange: null,
    open: null,
    escalate: false,
    resolve: null,
    events: [],
  };

  if (result === CheckResult.FAILURE) {
    monitor.consecutiveFailures += 1;
    monitor.consecutiveSuccesses = 0;
    if (monitor.consecutiveFailures === 1 || !monitor.firstFailureAt) {
      monitor.firstFailureAt = checkedAt;
    }

    if (openIncident) {
      plan.escalate =
        openIncident.severity === IncidentSeverity.MINOR &&
        checkedAt.getTime() - openIncident.startedAt.getTime() > MAJOR_AFTER_MS;
    } else if (monitor.consecutiveFailures >= thresholds.failure) {
      plan.open = {
        startedAt: monitor.firstFailureAt,
        confirmedAt: checkedAt,
        failures: monitor.consecutiveFailures,
        title: `${monitor.name} is down`,
      };
      monitor.status = MonitorStatus.DOWN;
    }
    // Otherwise unconfirmed: PENDING stays PENDING, UP stays UP.
  } else {
    monitor.consecutiveSuccesses += 1;
    monitor.consecutiveFailures = 0;
    monitor.firstFailureAt = null;

    if (openIncident) {
      if (monitor.consecutiveSuccesses === 1) {
        plan.events.push({
          type: IncidentEventType.SERVICE_RECOVERED,
          message: 'Check succeeded',
          at: checkedAt,
        });
      }
      if (monitor.consecutiveSuccesses >= thresholds.recovery) {
        const durationSeconds = Math.round(
          (checkedAt.getTime() - openIncident.startedAt.getTime()) / 1000,
        );
        plan.resolve = { resolvedAt: checkedAt, durationSeconds };
        plan.events.push({
          type: IncidentEventType.INCIDENT_RESOLVED,
          message: `Incident resolved after ${plural(monitor.consecutiveSuccesses, 'successful check')}`,
          at: checkedAt,
        });
        monitor.status = MonitorStatus.UP;
      }
    } else {
      monitor.status = MonitorStatus.UP;
    }
  }

  plan.statusChange = monitor.status === from ? null : { from, to: monitor.status };
  return plan;
}

/** An incident opened or resolved by a check; Part 2 turns these into alerts. */
export interface IncidentTransition {
  type: 'OPENED' | 'RESOLVED';
  incidentId: string;
  title: string;
  durationSeconds: number | null;
}

export interface EvaluateResult {
  statusChange: StatusChange | null;
  transition: IncidentTransition | null;
}

@Injectable()
export class IncidentEngine {
  private readonly thresholds: EngineThresholds = {
    failure: getEnv().INCIDENT_FAILURE_THRESHOLD,
    recovery: getEnv().INCIDENT_RECOVERY_THRESHOLD,
  };

  /**
   * Runs inside the check processor's transaction, with the monitor row locked, so a
   * monitor can never get two open incidents (the partial unique index backs this up).
   * Mutates `monitor`; the caller saves it.
   */
  async evaluate(
    tx: EntityManager,
    monitor: Monitor,
    result: CheckResult,
    checkedAt: Date,
    errorMessage: string | null,
  ): Promise<EvaluateResult> {
    const incidents = tx.getRepository(Incident);
    const open = await incidents.findOneBy({
      monitorId: monitor.id,
      status: IncidentStatus.OPEN,
    });
    const plan = planCheckResult(monitor, open, result, checkedAt, this.thresholds);

    let incident = open;
    let transition: IncidentTransition | null = null;

    const events = [...plan.events];
    if (plan.open) {
      const cause = await this.firstErrorMessage(tx, monitor.id, plan.open.startedAt, errorMessage);
      incident = await incidents.save(
        incidents.create({
          monitorId: monitor.id,
          workspaceId: monitor.workspaceId,
          title: plan.open.title,
          status: IncidentStatus.OPEN,
          severity: IncidentSeverity.MINOR,
          cause,
          startedAt: plan.open.startedAt,
          resolvedAt: null,
          durationSeconds: null,
        }),
      );
      events.unshift(...openingEvents(plan.open, cause));
      transition = {
        type: 'OPENED',
        incidentId: incident.id,
        title: incident.title,
        durationSeconds: null,
      };
    }
    if (incident && plan.escalate) {
      await incidents.update(incident.id, { severity: IncidentSeverity.MAJOR });
    }
    if (incident && plan.resolve) {
      await incidents.update(incident.id, {
        status: IncidentStatus.RESOLVED,
        resolvedAt: plan.resolve.resolvedAt,
        durationSeconds: plan.resolve.durationSeconds,
      });
      transition = {
        type: 'RESOLVED',
        incidentId: incident.id,
        title: incident.title,
        durationSeconds: plan.resolve.durationSeconds,
      };
    }
    if (incident && events.length > 0) {
      await tx.getRepository(IncidentEvent).insert(
        events.map((e) => ({
          incidentId: incident.id,
          eventType: e.type,
          message: e.message,
          metadata: null,
          createdAt: e.at,
        })),
      );
    }

    return { statusChange: plan.statusChange, transition };
  }

  /** The cause is the streak's first error message (falls back to the current one). */
  private async firstErrorMessage(
    tx: EntityManager,
    monitorId: string,
    firstFailureAt: Date,
    fallback: string | null,
  ): Promise<string> {
    const first = await tx.getRepository(MonitorCheck).findOne({
      select: { errorMessage: true },
      where: { monitorId, checkedAt: firstFailureAt, result: CheckResult.FAILURE },
    });
    return first?.errorMessage ?? fallback ?? 'Check failed';
  }
}

/**
 * Resolves a monitor's open incident because it was paused (no recovery alert). Call with
 * the monitor row locked (e.g. after updating it in the same transaction).
 */
export async function resolveOnPause(
  tx: EntityManager,
  monitorId: string,
  now: Date,
): Promise<{ id: string; durationSeconds: number } | null> {
  const incidents = tx.getRepository(Incident);
  const open = await incidents.findOneBy({ monitorId, status: IncidentStatus.OPEN });
  if (!open) return null;
  const durationSeconds = Math.round((now.getTime() - open.startedAt.getTime()) / 1000);
  await incidents.update(open.id, {
    status: IncidentStatus.RESOLVED,
    resolvedAt: now,
    durationSeconds,
  });
  await tx.getRepository(IncidentEvent).insert({
    incidentId: open.id,
    eventType: IncidentEventType.INCIDENT_RESOLVED,
    message: 'Resolved: monitor paused',
    metadata: { reason: 'paused' },
    createdAt: now,
  });
  return { id: open.id, durationSeconds };
}
