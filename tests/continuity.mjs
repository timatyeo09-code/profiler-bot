import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incidentTargets, formatUKTime } from '../js/bil-continuity-core.mjs';

test('acknowledgement uses the report time; restoration uses the earlier outage start', () => {
  const result = incidentTargets({ outageStartedAt: '2026-12-15T23:50:00Z', reportedAt: '2026-12-16T00:10:00Z', lastUpdateAt: '2026-12-16T00:30:00Z' });
  assert.equal(result.acknowledgeBy.toISOString(), '2026-12-16T00:40:00.000Z');
  assert.equal(result.restoreBy.toISOString(), '2026-12-16T03:50:00.000Z');
  assert.equal(result.updateBy.toISOString(), '2026-12-16T01:30:00.000Z');
});

test('no next-update time is invented before an acknowledgement/update is entered', () => {
  assert.equal(incidentTargets({ outageStartedAt: '2026-12-15T10:00:00Z', reportedAt: '2026-12-15T10:00:00Z' }).updateBy, null);
});

test('elapsed targets remain correct across the UK spring clock change', () => {
  const result = incidentTargets({ outageStartedAt: '2027-03-28T00:50:00Z', reportedAt: '2027-03-28T00:50:00Z', lastUpdateAt: '2027-03-28T00:55:00Z' });
  assert.equal(result.acknowledgeBy.toISOString(), '2027-03-28T01:20:00.000Z');
  assert.match(formatUKTime(result.acknowledgeBy), /02:20/);
  assert.equal(result.restoreBy.toISOString(), '2027-03-28T04:50:00.000Z');
});

test('invalid and contradictory incident times are rejected', () => {
  assert.throws(() => incidentTargets({ outageStartedAt: '', reportedAt: '' }), /Enter/);
  assert.throws(() => incidentTargets({ outageStartedAt: 'invalid', reportedAt: '2026-12-15T10:00:00Z' }), /Check/);
  assert.throws(() => incidentTargets({ outageStartedAt: '2026-12-15T11:00:00Z', reportedAt: '2026-12-15T10:00:00Z' }), /cannot be before/);
  assert.throws(() => incidentTargets({ outageStartedAt: '2026-12-15T09:00:00Z', reportedAt: '2026-12-15T10:00:00Z', lastUpdateAt: '2026-12-15T09:30:00Z' }), /cannot be before/);
});
