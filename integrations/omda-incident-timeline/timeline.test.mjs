import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIncidentTimeline } from './timeline.mjs';

test('sorts records stably and summarizes levels, events and requests', () => {
  const result = buildIncidentTimeline([
    { tsMs: 200, level: 'error', event: 'provider_failed', requestId: 'r2', message: 'failed' },
    { tsMs: 100, level: 'warn', event: 'retry_scheduled', request_id: 'r1' },
    { tsMs: 100, level: 'info', requestId: 'r1' },
  ]);
  assert.deepEqual(result.timeline.map(x => x.tsMs), [100, 100, 200]);
  assert.equal(result.summary.total, 3);
  assert.equal(result.summary.uniqueRequests, 2);
  assert.equal(result.summary.byLevel.error, 1);
  assert.equal(result.summary.byEvent.retry_scheduled, 1);
});

test('redacts bearer, named secrets, provider tokens and private keys', () => {
  const result = buildIncidentTimeline([{ tsMs: 1, message:
    'Bearer abc.def token=supersecret gsk_abcdefghijklmnop -----BEGIN PRIVATE KEY-----secret-----END PRIVATE KEY-----' }]);
  const message = result.timeline[0].message;
  assert.doesNotMatch(message, /abc\.def|supersecret|gsk_abcdefghijklmnop|PRIVATE KEY-----secret/);
  assert.match(message, /\[REDACTED\]/);
});

test('keeps only allowlisted metadata and safely bounds labels', () => {
  const result = buildIncidentTimeline([{ tsMs: 1, requestId: 'req-1', apiKey: 'do-not-copy', stack: 'private' }]);
  assert.equal(result.timeline[0].requestId, 'req-1');
  assert.equal('apiKey' in result.timeline[0], false);
  assert.equal('stack' in result.timeline[0], false);
});

test('filters by inclusive time window', () => {
  const result = buildIncidentTimeline([{ tsMs: 10 }, { tsMs: 20 }, { tsMs: 30 }], { sinceMs: 20, untilMs: 30 });
  assert.deepEqual(result.timeline.map(x => x.tsMs), [20, 30]);
});

test('rejects malformed records and invalid windows', () => {
  assert.throws(() => buildIncidentTimeline([null]), /must be an object/);
  assert.throws(() => buildIncidentTimeline([{ tsMs: -1 }]), /timestamp/);
  assert.throws(() => buildIncidentTimeline([], { sinceMs: 2, untilMs: 1 }), /time window/);
  assert.throws(() => buildIncidentTimeline({}, {}), /array/);
});

test('rejects more than the bounded entry count', () => {
  assert.throws(() => buildIncidentTimeline(new Array(10_001).fill({ tsMs: 1 })), /at most/);
});
