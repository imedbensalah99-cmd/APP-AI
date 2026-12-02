import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { down as downSitePreviews } from '../../db/migrations/20261202_000001_omda_worker_site_previews.js';
import { mintDashboardToken } from '../helpers/auth.js';

let app: Express;
let dashboardToken = '';
let originalEncryptionKey: string | undefined;

async function request(method: string, path: string, body?: unknown, token: string | null = dashboardToken) {
  const server = app.listen(0);
  const address = server.address() as { port: number };
  try {
    const response = await fetch('http://127.0.0.1:' + address.port + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null), headers: response.headers };
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

async function createWorker(label: string) {
  const response = await request('POST', '/api/omda/workers', { label });
  expect(response.status).toBe(201);
  return response.body as { worker: { id: string; workerId: string }; workerToken: string };
}

async function createRunningSession(label: string): Promise<string> {
  const created = await request('POST', '/api/omda/task-sessions', {
    label,
    planSha256: 'b'.repeat(64),
  });
  expect(created.status).toBe(201);
  const id = created.body.session.id as string;
  const started = await request('POST', '/api/omda/task-sessions/' + id + '/transitions', {
    action: 'start',
    expectedRevision: 0,
  });
  expect(started.status).toBe(200);
  return id;
}

async function assign(workerId: string, sessionId: string) {
  const response = await request('POST', '/api/omda/workers/' + workerId + '/assignments', { sessionId });
  expect(response.status).toBe(201);
}

async function claim(workerToken: string, sessionId: string) {
  const response = await request(
    'POST',
    '/api/omda/worker/task-sessions/' + sessionId + '/lease/claim',
    { ttlSeconds: 90 },
    workerToken,
  );
  expect(response.status).toBe(201);
  return response.body as { lease: { leaseId: string; revision: number }; leaseToken: string };
}

async function createPreviewApproval(workerId: string, sessionId: string) {
  const response = await request('POST', '/api/omda/workers/' + workerId + '/approvals', {
    sessionId,
    action: 'website.preview',
    ttlSeconds: 120,
  });
  expect(response.status).toBe(201);
  return response.body.approval.id as string;
}

function previewBody(
  approvalId: string,
  lease: { lease: { leaseId: string; revision: number }; leaseToken: string },
  site: {
    title: string;
    tagline: string;
    language: 'en' | 'ar';
    theme: 'slate' | 'indigo' | 'emerald';
    sections: Array<{ kind: 'text' | 'feature' | 'callout'; heading: string; body: string }>;
  },
) {
  return {
    approvalId,
    action: 'website.preview',
    leaseId: lease.lease.leaseId,
    leaseToken: lease.leaseToken,
    leaseRevision: lease.lease.revision,
    site,
  };
}

const safeSite = {
  title: 'OMDA Studio',
  tagline: 'A static preview generated locally after approval.',
  language: 'en' as const,
  theme: 'indigo' as const,
  sections: [
    { kind: 'feature' as const, heading: 'Bounded output', body: 'A responsive layout with fixed styles and no remote resources.' },
    { kind: 'text' as const, heading: 'Human control', body: 'Each preview requires its own short-lived approval.' },
  ],
};

describe('OMDA approved static website previews', () => {
  beforeAll(() => {
    originalEncryptionKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = '6'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashboardToken = mintDashboardToken('site-preview-owner@example.com');
  });

  afterAll(() => {
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it('creates, lists and exports a responsive static HTML preview with a verified digest', async () => {
    const worker = await createWorker('site-preview-worker');
    const sessionId = await createRunningSession('Create static site preview');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createPreviewApproval(worker.worker.id, sessionId);
    const site = {
      ...safeSite,
      title: '<script>alert(1)</script> OMDA',
      sections: [{ kind: 'feature' as const, heading: '<img src=x onerror=alert(1)>', body: 'Escaped text only: <svg onload=alert(1)> and & characters.' }],
    };
    const consumed = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      previewBody(approvalId, lease, site),
      worker.workerToken,
    );
    expect(consumed.status).toBe(200);
    expect(consumed.body).toMatchObject({
      decision: 'approved_and_consumed',
      executionStarted: false,
      effect: 'static_site_preview_created',
      replayed: false,
      sitePreview: { title: '<script>alert(1)</script> OMDA', status: 'succeeded' },
      sitePreviewVerification: { valid: true },
    });

    const listed = await request('GET', '/api/omda/workers/' + worker.worker.id + '/site-previews');
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0].verification.valid).toBe(true);
    const previewId = listed.body.items[0].preview.id as string;

    const exported = await request(
      'GET',
      '/api/omda/workers/' + worker.worker.id + '/site-previews/' + previewId + '/export',
    );
    expect(exported.status).toBe(200);
    expect(exported.body.verification.valid).toBe(true);
    expect(exported.body.preview.html).toContain("default-src 'none'");
    expect(exported.body.preview.html).toContain('&lt;script&gt;');
    expect(exported.body.preview.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(exported.body.preview.html).not.toContain('<script');
    expect(exported.body.preview.html).not.toMatch(/<img\b/i);
    expect(exported.body.preview.html).not.toMatch(/<svg\b/i);
    expect(exported.headers.get('x-content-type-options')).toBe('nosniff');
    expect(exported.headers.get('content-security-policy')).toContain('sandbox');
  });

  it('replays identical site content and rejects changed content for a consumed approval', async () => {
    const worker = await createWorker('site-preview-replay-worker');
    const sessionId = await createRunningSession('Replay static site preview');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createPreviewApproval(worker.worker.id, sessionId);
    const body = previewBody(approvalId, lease, safeSite);
    const first = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume', body, worker.workerToken);
    expect(first.status).toBe(200);
    const replay = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume', body, worker.workerToken);
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.sitePreview.id).toBe(first.body.sitePreview.id);

    const changed = previewBody(approvalId, lease, { ...safeSite, title: 'Changed site' });
    const conflict = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume', changed, worker.workerToken);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.type).toBe('site_preview_replay_conflict');
  });

  it('rejects invalid definitions before consuming approval and isolates owner access', async () => {
    const worker = await createWorker('site-preview-validation-worker');
    const sessionId = await createRunningSession('Validate site definition');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createPreviewApproval(worker.worker.id, sessionId);
    const invalid = previewBody(approvalId, lease, { ...safeSite, sections: [] });
    const rejected = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume', invalid, worker.workerToken);
    expect(rejected.status).toBe(400);
    const approvals = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals');
    expect(approvals.body.items[0].approval).toMatchObject({ id: approvalId, status: 'approved', revision: 1 });

    const otherOwner = mintDashboardToken('other-site-preview-owner@example.com');
    const denied = await request('GET', '/api/omda/workers/' + worker.worker.id + '/site-previews', undefined, otherOwner);
    expect(denied.status).toBe(404);
  });

  it('detects stored HTML tampering and refuses rollback while previews are retained', async () => {
    const worker = await createWorker('site-preview-integrity-worker');
    const sessionId = await createRunningSession('Protect static preview');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createPreviewApproval(worker.worker.id, sessionId);
    const consumed = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      previewBody(approvalId, lease, safeSite),
      worker.workerToken,
    );
    expect(consumed.status).toBe(200);
    const previewId = consumed.body.sitePreview.id as string;
    expect(() => downSitePreviews(getDb())).toThrow(/previews are retained/i);

    getDb().exec('DROP TRIGGER IF EXISTS trg_omda_worker_site_previews_no_update');
    const tamperedHtml = '<html>tampered</html>';
    getDb().prepare('UPDATE omda_worker_site_previews SET html_content = ?, content_bytes = ? WHERE id = ?')
      .run(tamperedHtml, Buffer.byteLength(tamperedHtml, 'utf8'), previewId);
    const tampered = await request('GET', '/api/omda/workers/' + worker.worker.id + '/site-previews/' + previewId + '/export');
    expect(tampered.status).toBe(409);
    expect(tampered.body.error.type).toBe('site_preview_integrity_invalid');
  });
});
