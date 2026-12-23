import { CheckResult, MonitorStatus } from '@pulsewatch/shared';
import { checkEvents, transitionEvent } from './live-events';
import { sseFrame } from './event-bus.service';

const base = {
  monitorId: 'm1',
  result: CheckResult.SUCCESS,
  httpStatus: 200,
  responseTimeMs: 120,
  checkedAt: new Date('2026-12-23T10:00:00.000Z'),
  status: MonitorStatus.UP,
  statusChange: null,
  transition: null,
};

describe('checkEvents', () => {
  it('a plain check is one monitor.checked event', () => {
    expect(checkEvents(base)).toEqual([
      {
        event: 'monitor.checked',
        data: {
          monitorId: 'm1',
          result: 'SUCCESS',
          httpStatus: 200,
          responseTimeMs: 120,
          checkedAt: '2026-12-23T10:00:00.000Z',
          status: 'UP',
        },
      },
    ]);
  });

  it('orders check, status change, then incident', () => {
    const events = checkEvents({
      ...base,
      result: CheckResult.FAILURE,
      httpStatus: null,
      status: MonitorStatus.DOWN,
      statusChange: { from: MonitorStatus.UP, to: MonitorStatus.DOWN },
      transition: { type: 'OPENED', incidentId: 'i1', title: 'API is down', durationSeconds: null },
    });
    expect(events.map((e) => e.event)).toEqual([
      'monitor.checked',
      'monitor.status_changed',
      'incident.opened',
    ]);
    expect(events[2]!.data).toEqual({ incidentId: 'i1', monitorId: 'm1', title: 'API is down' });
  });
});

describe('transitionEvent', () => {
  it('maps RESOLVED to incident.resolved with its duration', () => {
    expect(
      transitionEvent('m1', {
        type: 'RESOLVED',
        incidentId: 'i1',
        title: 'x',
        durationSeconds: 90,
      }),
    ).toEqual({
      event: 'incident.resolved',
      data: { incidentId: 'i1', monitorId: 'm1', durationSeconds: 90 },
    });
  });
});

describe('sseFrame', () => {
  it('formats one event with a single JSON data line', () => {
    expect(sseFrame('monitor.checked', { a: 'line1\nline2' })).toBe(
      'event: monitor.checked\ndata: {"a":"line1\\nline2"}\n\n',
    );
  });
});
