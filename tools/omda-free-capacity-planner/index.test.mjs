import test from 'node:test';
import assert from 'node:assert/strict';
import { planFreeCapacity } from './index.mjs';

const service = (serviceId, projectedActiveHours, extra = {}) => ({
  serviceId, projectedActiveHours, keepAliveEnabled: false,
  localPersistentDataRequired: false, ...extra
});
const input = services => ({ schemaVersion: 1, periodDays: 30, services });

test('projects shared workspace hours across services', () => {
  const result = planFreeCapacity(input([service('api', 300), service('preview', 200)]));
  assert.equal(result.projectedWorkspaceHours, 500);
  assert.equal(result.headroomHours, 250);
  assert.equal(result.status, 'within_limit');
});

test('flags a projection near the monthly workspace limit', () => {
  const result = planFreeCapacity(input([service('api', 680)]));
  assert.equal(result.status, 'near_limit');
  assert.ok(result.warnings.some(item => item.code === 'WORKSPACE_HOURS_NEAR_LIMIT'));
});

test('flags a projection exceeding the shared workspace limit', () => {
  const result = planFreeCapacity(input([service('api', 720), service('worker', 40)]));
  assert.equal(result.status, 'over_limit');
  assert.equal(result.headroomHours, -10);
});

test('warns about keep-alive traffic and ephemeral local state', () => {
  const result = planFreeCapacity(input([service('api', 720, { keepAliveEnabled: true, localPersistentDataRequired: true })]));
  assert.deepEqual(result.warnings.map(item => item.code), ['KEEPALIVE_CONSUMES_HOURS', 'EPHEMERAL_FILESYSTEM_RISK', 'WORKSPACE_HOURS_NEAR_LIMIT']);
});

test('rejects unknown fields instead of silently ignoring them', () => {
  assert.throws(() => planFreeCapacity({ ...input([service('api', 1)]), deploy: true }), /unknown input field/);
  assert.throws(() => planFreeCapacity(input([{ ...service('api', 1), token: 'secret' }])), /unknown service field/);
});

test('rejects duplicate identifiers and invalid hour ranges', () => {
  assert.throws(() => planFreeCapacity(input([service('api', 1), service('api', 2)])), /unique/);
  assert.throws(() => planFreeCapacity(input([service('api', 721)])), /outside/);
});

test('enforces service-count and period bounds', () => {
  assert.throws(() => planFreeCapacity({ schemaVersion: 1, periodDays: 32, services: [service('api', 1)] }), /periodDays/);
  assert.throws(() => planFreeCapacity(input(Array.from({ length: 26 }, (_, i) => service(`svc-${i}`, 0)))), /1 to 25/);
});

test('rejects non-finite and negative projections', () => {
  assert.throws(() => planFreeCapacity(input([service('api', -1)])), /outside/);
  assert.throws(() => planFreeCapacity(input([service('api', Infinity)])), /outside/);
});
