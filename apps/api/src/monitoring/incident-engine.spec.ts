import { CheckResult, MonitorStatus } from '@pulsewatch/shared';
import { applyCheckResult } from './incident-engine.service';

const F = CheckResult.FAILURE;
const S = CheckResult.SUCCESS;
const T = { failure: 2, recovery: 2 };

function run(start: MonitorStatus, results: CheckResult[], thresholds = T) {
  const monitor = {
    status: start,
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    firstFailureAt: null as Date | null,
  };
  const changes = results.map((r, i) =>
    applyCheckResult(monitor, r, new Date(i * 60_000), thresholds),
  );
  return { monitor, changes };
}

describe('incident engine stub (status only)', () => {
  it('PENDING → UP on the first success', () => {
    const { monitor, changes } = run(MonitorStatus.PENDING, [S]);
    expect(monitor.status).toBe(MonitorStatus.UP);
    expect(changes).toEqual([{ from: 'PENDING', to: 'UP' }]);
  });

  it('a single failure does not flip UP to DOWN (F,S,F stays UP)', () => {
    const { monitor, changes } = run(MonitorStatus.UP, [F, S, F]);
    expect(monitor.status).toBe(MonitorStatus.UP);
    expect(changes).toEqual([null, null, null]);
  });

  it('F,F flips to DOWN and keeps firstFailureAt = first failure', () => {
    const { monitor, changes } = run(MonitorStatus.UP, [S, F, F, F]);
    expect(monitor.status).toBe(MonitorStatus.DOWN);
    expect(monitor.firstFailureAt).toEqual(new Date(60_000));
    expect(monitor.consecutiveFailures).toBe(3);
    expect(changes).toEqual([null, null, { from: 'UP', to: 'DOWN' }, null]);
  });

  it('PENDING stays PENDING until failures are confirmed', () => {
    expect(run(MonitorStatus.PENDING, [F]).monitor.status).toBe(MonitorStatus.PENDING);
    expect(run(MonitorStatus.PENDING, [F, F]).monitor.status).toBe(MonitorStatus.DOWN);
  });

  it('DOWN needs consecutive successes to recover (S,F resets)', () => {
    const { monitor, changes } = run(MonitorStatus.UP, [F, F, S, F, S, S]);
    expect(monitor.status).toBe(MonitorStatus.UP);
    expect(changes.filter(Boolean)).toEqual([
      { from: 'UP', to: 'DOWN' },
      { from: 'DOWN', to: 'UP' },
    ]);
    expect(changes[3]).toBeNull(); // S then F: still DOWN
    expect(monitor.firstFailureAt).toBeNull();
  });

  it('honours configured thresholds', () => {
    expect(run(MonitorStatus.UP, [F], { failure: 1, recovery: 1 }).monitor.status).toBe('DOWN');
    expect(run(MonitorStatus.UP, [F, F], { failure: 3, recovery: 1 }).monitor.status).toBe('UP');
  });
});
