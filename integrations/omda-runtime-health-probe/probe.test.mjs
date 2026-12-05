import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { probeRuntime } from './probe.mjs';

async function withServer(handler, run) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
}

test('passes only when both liveness and readiness are healthy', async () => {
  await withServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/livez' ? { status: 'ok' } : { status: 'ok', ready_upstreams: 1 }));
  }, async url => {
    const result = await probeRuntime(url);
    assert.equal(result.ok, true);
    assert.deepEqual(result.checks.map(c => c.status), ['pass', 'pass']);
  });
});

test('reports readiness failure without leaking response text', async () => {
  await withServer((req, res) => {
    res.statusCode = req.url === '/readyz' ? 503 : 200;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/readyz' ? { status: 'unavailable', reason: 'no_upstreams_configured' } : { status: 'ok' }));
  }, async url => {
    const result = await probeRuntime(url);
    assert.equal(result.ok, false);
    assert.equal(result.checks[1].reason, 'no_upstreams_configured');
  });
});

test('rejects non-HTTPS remote endpoints before making requests', async () => {
  await assert.rejects(() => probeRuntime('http://example.com'), /https_required/);
});

test('rejects credential-bearing URLs', async () => {
  await assert.rejects(() => probeRuntime('https://user:pass@example.com'), /credentials/);
});

test('does not follow redirects', async () => {
  await withServer((_req, res) => { res.writeHead(302, { location: '/elsewhere' }).end(); }, async url => {
    const result = await probeRuntime(url);
    assert.equal(result.ok, false);
    assert.equal(result.checks[0].reason, 'unreachable');
  });
});
