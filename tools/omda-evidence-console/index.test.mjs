import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSnapshot } from './index.mjs';

const now = Date.parse('2026-12-29T05:00:00.000Z');
const good = () => ({
  schemaVersion: 1,
  capturedAt: new Date(now - 5 * 60_000).toISOString(),
  service: { status: 'live', commit: 'a'.repeat(40), health: 'healthy' },
  ci: { conclusion: 'success' },
  resources: { instanceHoursPct: 30, bandwidthPct: 20, buildMinutesPct: 10 }
});

test('returns PASS for complete fresh evidence', () => assert.equal(evaluateSnapshot(good(), { now }).decision, 'PASS'));
test('returns HOLD when evidence is stale', () => assert.equal(evaluateSnapshot({ ...good(), capturedAt: new Date(now-120*60_000).toISOString() }, { now }).decision, 'HOLD'));
test('returns HOLD when any required evidence is unknown', () => {
  const s=good(); s.resources.bandwidthPct=null;
  assert.equal(evaluateSnapshot(s,{now}).decision,'HOLD');
});
test('returns BLOCK for failed CI', () => { const s=good(); s.ci.conclusion='failure'; assert.equal(evaluateSnapshot(s,{now}).decision,'BLOCK'); });
test('returns BLOCK for unhealthy service', () => { const s=good(); s.service.health='unhealthy'; assert.equal(evaluateSnapshot(s,{now}).decision,'BLOCK'); });
test('returns BLOCK when a resource reaches 100 percent', () => { const s=good(); s.resources.buildMinutesPct=100; assert.equal(evaluateSnapshot(s,{now}).decision,'BLOCK'); });
test('rejects unknown fields to prevent hidden payloads', () => { const s=good(); s.secret='do-not-accept'; assert.throws(()=>evaluateSnapshot(s,{now}),/Unknown snapshot field/); });
test('rejects malformed commit SHA', () => { const s=good(); s.service.commit='abc'; assert.throws(()=>evaluateSnapshot(s,{now}),/40-character SHA/); });
test('rejects future evidence', () => { const s=good(); s.capturedAt=new Date(now+120_000).toISOString(); assert.throws(()=>evaluateSnapshot(s,{now}),/future/); });
test('rejects impossible resource values but reports real overage', () => { const s=good(); s.resources.bandwidthPct=130; assert.equal(evaluateSnapshot(s,{now}).decision,'BLOCK'); assert.equal(evaluateSnapshot(s,{now}).resourceHeadroomPct.bandwidthPct,-30); s.resources.bandwidthPct=1001; assert.throws(()=>evaluateSnapshot(s,{now}),/percentage/); });
test('does not mutate the source snapshot', () => { const s=good(); const before=JSON.stringify(s); evaluateSnapshot(s,{now}); assert.equal(JSON.stringify(s),before); });
