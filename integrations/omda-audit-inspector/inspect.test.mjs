import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuditLedger} from '../omda-freellmapi-audit/audit.mjs';
import {inspectAuditExport} from './inspect.mjs';

function sample() {
  const ledger = createAuditLedger();
  ledger.append({type:'task.created', taskId:'task-1', detail:'created', at:'2026-12-11T05:00:00.000Z'});
  ledger.append({type:'task.completed', taskId:'task-1', detail:'done', at:'2026-12-11T05:01:00.000Z'});
  return ledger.exportJson();
}

test('reports valid chain counts and time bounds without event details', () => {
  const result = inspectAuditExport(sample());
  assert.equal(result.valid, true);
  assert.equal(result.eventCount, 2);
  assert.deepEqual({...result.eventTypes}, {'task.created':1,'task.completed':1});
  assert.equal(result.firstTimestamp, '2026-12-11T05:00:00.000Z');
  assert.equal(result.detailDisclosure, false);
  assert.equal('events' in result, false);
});

test('detects modified event content', () => {
  const parsed = JSON.parse(sample());
  parsed.events[0].detail = 'changed';
  assert.equal(inspectAuditExport(JSON.stringify(parsed)).valid, false);
});

test('detects reordered events', () => {
  const parsed = JSON.parse(sample());
  parsed.events.reverse();
  assert.equal(inspectAuditExport(JSON.stringify(parsed)).valid, false);
});

test('rejects unknown top-level fields', () => {
  const parsed = JSON.parse(sample());
  parsed.extra = true;
  assert.throws(() => inspectAuditExport(JSON.stringify(parsed)), /schema/);
});

test('rejects oversized input before parsing', () => {
  assert.throws(() => inspectAuditExport(' '.repeat(256 * 1024 + 1)), /256 KiB/);
});

test('rejects malformed JSON', () => {
  assert.throws(() => inspectAuditExport('{'), /Invalid JSON/);
});

test('accepts empty valid export', () => {
  assert.equal(inspectAuditExport('{"schemaVersion":1,"events":[]}').valid, true);
});
