import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDeploymentPosture } from './index.mjs';
const valid = {
  serviceName: 'omda-secure-staging', plan: 'free', autoDeploy: false,
  healthCheckPath: '/healthz', ipAllowList: [{ cidrBlock: '203.0.113.8/32', description: 'approved test source' }],
  maintenanceMode: { enabled: false }, region: 'frankfurt', runtime: 'docker',
};
test('flags universal IPv4 ingress without exposing allowlist values', () => {
  const report = analyzeDeploymentPosture({ ...valid, ipAllowList: [{ cidrBlock: '0.0.0.0/0', description: 'everywhere' }] });
  assert.equal(report.posture, 'needs_attention');
  assert.equal(report.findings[0].code, 'PUBLIC_INGRESS');
  assert.equal(JSON.stringify(report).includes('0.0.0.0'), false);
});
test('flags universal IPv6 ingress', () => {
  const report = analyzeDeploymentPosture({ ...valid, ipAllowList: [{ cidrBlock: '::/0', description: 'all' }] });
  assert.equal(report.findings[0].code, 'PUBLIC_INGRESS');
});
test('reports missing health check and free-tier constraints', () => {
  const report = analyzeDeploymentPosture({ ...valid, healthCheckPath: '' });
  assert.equal(report.counts.warning, 1);
  assert.equal(report.counts.info, 1);
});
test('does not claim live verification', () => { assert.equal(analyzeDeploymentPosture(valid).liveVerification, false); });
test('rejects unknown keys that could contain secrets', () => { assert.throws(() => analyzeDeploymentPosture({ ...valid, apiKey: 'do-not-accept' }), /Unknown field/); });
test('rejects malformed health paths', () => { assert.throws(() => analyzeDeploymentPosture({ ...valid, healthCheckPath: '//evil.example' }), /healthCheckPath/); });
test('bounds allowlist entries', () => { assert.throws(() => analyzeDeploymentPosture({ ...valid, ipAllowList: Array(21).fill({ cidrBlock: '192.0.2.1/32' }) }), /ipAllowList/); });
test('rejects malformed maintenance configuration', () => { assert.throws(() => analyzeDeploymentPosture({ ...valid, maintenanceMode: { enabled: 'false', uri: 'secret' } }), /maintenanceMode/); });
test('rejects control characters in configuration labels', () => { assert.throws(() => analyzeDeploymentPosture({ ...valid, serviceName: 'omda' + String.fromCharCode(10) + 'secure' }), /serviceName/); });
