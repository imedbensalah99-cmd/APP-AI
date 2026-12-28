import { describe, expect, it } from 'vitest';
import { compareSnapshots, validateSnapshot, formatReport } from './index.mjs';

const now = Date.parse('2026-12-28T05:00:00.000Z');
const snapshot = (overrides = {}) => ({
  schemaVersion: 1,
  capturedAt: '2026-12-28T05:00:00.000Z',
  service: { status: 'live', commit: 'a'.repeat(40), health: 'healthy' },
  ci: { conclusion: 'success' },
  resources: { instanceHoursPct: 30, bandwidthPct: 20, buildMinutesPct: 10 },
  ...overrides,
});

describe('OMDA runtime drift auditor', () => {
  it('validates a complete snapshot', () => expect(validateSnapshot(snapshot()).schemaVersion).toBe(1));
  it('rejects unknown fields to prevent accidental secret passthrough', () => {
    expect(() => validateSnapshot({ ...snapshot(), token: 'secret' })).toThrow(/Unknown snapshot field/);
  });
  it('rejects malformed commit identifiers', () => {
    expect(() => validateSnapshot({ ...snapshot(), service: { ...snapshot().service, commit: 'short' } })).toThrow(/40-character SHA/);
  });
  it('rejects out-of-range resource percentages', () => {
    expect(() => validateSnapshot({ ...snapshot(), resources: { ...snapshot().resources, bandwidthPct: 101 } })).toThrow(/0 to 100/);
  });
  it('detects a health regression', () => {
    const current = snapshot({ service: { ...snapshot().service, health: 'unhealthy' } });
    expect(compareSnapshots(snapshot(), current, { now }).decision).toBe('regression');
  });
  it('detects a CI failure', () => {
    const current = snapshot({ ci: { conclusion: 'failure' } });
    expect(compareSnapshots(snapshot(), current, { now }).regressions[0].code).toBe('SERVICE_OR_CI_FAILURE');
  });
  it('holds when evidence is unknown', () => {
    const current = snapshot({ service: { ...snapshot().service, health: 'unknown' } });
    expect(compareSnapshots(snapshot(), current, { now }).decision).toBe('hold');
  });
  it('holds when the snapshot is stale', () => {
    const current = snapshot({ capturedAt: '2026-12-28T02:00:00.000Z' });
    expect(compareSnapshots(snapshot(), current, { now }).findings[0].code).toBe('STALE_SNAPSHOT');
  });
  it('detects crossing the 90 percent resource warning', () => {
    const current = snapshot({ resources: { ...snapshot().resources, instanceHoursPct: 92 } });
    expect(compareSnapshots(snapshot(), current, { now }).regressions.some(x => x.code === 'RESOURCE_WARNING_CROSSED')).toBe(true);
  });
  it('reports reduced resource usage as an improvement', () => {
    const current = snapshot({ resources: { ...snapshot().resources, bandwidthPct: 8 } });
    expect(compareSnapshots(snapshot(), current, { now }).improvements[0].field).toBe('bandwidthPct');
  });
  it('rejects invalid freshness configuration', () => {
    expect(() => compareSnapshots(snapshot(), snapshot(), { maxAgeMinutes: 0, now })).toThrow(/1..1440/);
  });
  it('formats a readable markdown report', () => {
    expect(formatReport(compareSnapshots(snapshot(), snapshot(), { now }))).toContain('Decision: **STABLE**');
  });
  it('does not mutate caller snapshots', () => {
    const baseline = snapshot();
    const before = JSON.stringify(baseline);
    compareSnapshots(baseline, snapshot(), { now });
    expect(JSON.stringify(baseline)).toBe(before);
  });
});
