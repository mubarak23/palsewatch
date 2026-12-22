import {
  CheckResult,
  IncidentEventType,
  IncidentSeverity,
  MonitorStatus,
} from '@pulsewatch/shared';
import {
  type EngineMonitor,
  type EnginePlan,
  type EngineThresholds,
  MAJOR_AFTER_MS,
  openingEvents,
  type OpenIncident,
  type PlannedEvent,
  planCheckResult,
} from './incident-engine.service';

const { SUCCESS: S, FAILURE: F } = CheckResult;
const T0 = Date.parse('2026-12-01T12:00:00Z');
const MIN = 60_000;

/**
 * Replays results one minute apart through the pure engine, keeping an in-memory incident
 * the way IncidentEngine persists it. Returns every plan plus the final state.
 */
function run(
  results: CheckResult[],
  opts: { status?: MonitorStatus; thresholds?: EngineThresholds; stepMs?: number } = {},
) {
  const thresholds = opts.thresholds ?? { failure: 2, recovery: 2 };
  const monitor: EngineMonitor = {
    name: 'Payment API',
    status: opts.status ?? MonitorStatus.PENDING,
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    firstFailureAt: null,
  };
  let open: OpenIncident | null = null;
  const incidents: {
    startedAt: Date;
    severity: IncidentSeverity;
    resolvedAt: Date | null;
    durationSeconds: number | null;
  }[] = [];
  const plans: EnginePlan[] = [];
  /** Events as IncidentEngine writes them (opening events use the first failure's message). */
  const events: PlannedEvent[][] = [];
  let firstMessage = '';

  results.forEach((r, i) => {
    const at = new Date(T0 + i * (opts.stepMs ?? MIN));
    const plan = planCheckResult(monitor, open, r, at, thresholds);
    plans.push(plan);
    if (r === F && monitor.consecutiveFailures === 1) firstMessage = `error ${i}`;
    events.push([...(plan.open ? openingEvents(plan.open, firstMessage) : []), ...plan.events]);
    if (plan.open) {
      if (open) throw new Error('double open');
      const incident = {
        startedAt: plan.open.startedAt,
        severity: IncidentSeverity.MINOR,
        resolvedAt: null,
        durationSeconds: null,
      };
      incidents.push(incident);
      open = incident;
    }
    const current = incidents.at(-1);
    if (current && plan.escalate) current.severity = IncidentSeverity.MAJOR;
    if (current && plan.resolve) {
      Object.assign(current, plan.resolve);
      open = null;
    }
  });
  return { monitor, plans, events, incidents, open };
}

const eventTypes = (plan: EnginePlan) => plan.events.map((e) => e.type);

describe('planCheckResult (spec §9, thresholds 2/2)', () => {
  it('F,S,F does not open an incident', () => {
    const { incidents, monitor } = run([F, S, F]);
    expect(incidents).toHaveLength(0);
    expect(monitor.status).toBe(MonitorStatus.UP);
  });

  it('F,F opens one with startedAt = the first failure, and marks the monitor DOWN', () => {
    const { incidents, plans, events, monitor } = run([F, F]);
    expect(incidents).toEqual([
      expect.objectContaining({ startedAt: new Date(T0), resolvedAt: null }),
    ]);
    expect(plans[1]!.open).toEqual({
      startedAt: new Date(T0),
      confirmedAt: new Date(T0 + MIN),
      failures: 2,
      title: 'Payment API is down',
    });
    expect(plans[1]!.statusChange).toEqual({ from: MonitorStatus.PENDING, to: MonitorStatus.DOWN });
    expect(events[1]).toEqual([
      { type: IncidentEventType.CHECK_FAILED, message: 'error 0', at: new Date(T0) },
      {
        type: IncidentEventType.FAILURE_CONFIRMED,
        message: '2 consecutive failed checks',
        at: new Date(T0 + MIN),
      },
      {
        type: IncidentEventType.INCIDENT_OPENED,
        message: 'Incident opened: error 0',
        at: new Date(T0 + MIN),
      },
    ]);
    expect(monitor.status).toBe(MonitorStatus.DOWN);
  });

  it('a single failure leaves PENDING and UP unchanged (unconfirmed)', () => {
    expect(run([F]).monitor.status).toBe(MonitorStatus.PENDING);
    expect(run([S, F]).monitor.status).toBe(MonitorStatus.UP);
    expect(run([S, F]).plans[1]!.statusChange).toBeNull();
  });

  it('open + S,F does not resolve, and the success streak resets', () => {
    const { incidents, plans, monitor, open } = run([F, F, S, F]);
    expect(eventTypes(plans[2]!)).toEqual([IncidentEventType.SERVICE_RECOVERED]);
    expect(plans[2]!.resolve).toBeNull();
    expect(plans[3]!.events).toEqual([]); // no new incident while one is open
    expect(incidents).toHaveLength(1);
    expect(open).not.toBeNull();
    expect(monitor).toMatchObject({ status: MonitorStatus.DOWN, consecutiveSuccesses: 0 });
  });

  it('open + S,S resolves at the second success with the correct duration', () => {
    const { incidents, plans, monitor } = run([F, F, S, S]);
    expect(eventTypes(plans[2]!)).toEqual([IncidentEventType.SERVICE_RECOVERED]);
    expect(eventTypes(plans[3]!)).toEqual([IncidentEventType.INCIDENT_RESOLVED]);
    // Started at the first failure (t0), resolved at the second success (t0 + 3 min).
    expect(incidents[0]).toMatchObject({
      resolvedAt: new Date(T0 + 3 * MIN),
      durationSeconds: 180,
    });
    expect(plans[3]!.statusChange).toEqual({ from: MonitorStatus.DOWN, to: MonitorStatus.UP });
    expect(monitor.status).toBe(MonitorStatus.UP);
  });

  it('a double open is impossible: further failures never open a second incident', () => {
    const { incidents, plans } = run([F, F, F, F, F, F]);
    expect(incidents).toHaveLength(1);
    expect(plans.filter((p) => p.open)).toHaveLength(1);
  });

  it('a new outage after recovery opens a new incident', () => {
    const { incidents } = run([F, F, S, S, F, F]);
    expect(incidents).toHaveLength(2);
    expect(incidents[1]!.startedAt).toEqual(new Date(T0 + 4 * MIN));
  });

  it('escalates MINOR → MAJOR on a failure more than 15 minutes after the start', () => {
    const step = 5 * MIN;
    const { plans, incidents } = run([F, F, F, F, F], { stepMs: step });
    // Failures at 0, 5, 10, 15, 20 min: only the one at 20 min is > 15 min.
    expect(plans.map((p) => p.escalate)).toEqual([false, false, false, false, true]);
    expect(incidents[0]!.severity).toBe(IncidentSeverity.MAJOR);
    expect(20 * MIN).toBeGreaterThan(MAJOR_AFTER_MS);
  });

  it('honours other thresholds (1 failure opens, 3 successes resolve)', () => {
    const { plans, events, incidents } = run([F, S, S, S], {
      thresholds: { failure: 1, recovery: 3 },
    });
    expect(events[0]!.map((e) => e.type)).toEqual([
      IncidentEventType.CHECK_FAILED,
      IncidentEventType.FAILURE_CONFIRMED,
      IncidentEventType.INCIDENT_OPENED,
    ]);
    expect(events[0]![1]!.message).toBe('1 consecutive failed check');
    expect(plans.map((p) => !!p.resolve)).toEqual([false, false, false, true]);
    expect(incidents[0]!.durationSeconds).toBe(180);
  });

  it('recovery threshold 1 adds SERVICE_RECOVERED and INCIDENT_RESOLVED together', () => {
    const { plans } = run([F, F, S], { thresholds: { failure: 2, recovery: 1 } });
    expect(eventTypes(plans[2]!)).toEqual([
      IncidentEventType.SERVICE_RECOVERED,
      IncidentEventType.INCIDENT_RESOLVED,
    ]);
  });

  it('a DOWN monitor without an incident (Phase 3 data) opens one on its next failure', () => {
    const { plans } = run([F], {
      status: MonitorStatus.DOWN,
      thresholds: { failure: 1, recovery: 2 },
    });
    expect(plans[0]!.open).not.toBeNull();
    expect(plans[0]!.statusChange).toBeNull(); // already DOWN
  });

  it('a DOWN monitor without an incident goes UP on its next success', () => {
    const { plans, monitor } = run([S], { status: MonitorStatus.DOWN });
    expect(plans[0]!.statusChange).toEqual({ from: MonitorStatus.DOWN, to: MonitorStatus.UP });
    expect(monitor.status).toBe(MonitorStatus.UP);
  });

  it('keeps firstFailureAt for the streak and clears it on success', () => {
    const { monitor } = run([S, F, F, F]);
    expect(monitor.firstFailureAt).toEqual(new Date(T0 + MIN));
    expect(run([F, S]).monitor.firstFailureAt).toBeNull();
  });
});
