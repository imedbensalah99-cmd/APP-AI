import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { TaskSessionError } from '../lib/omda-task-session-core.js';
import type { SessionUser } from '../services/auth.js';
import {
  assignOmdaWorkerToSession,
  listOmdaWorkerAssignments,
  revokeOmdaWorkerSessionAssignment,
  verifyOmdaWorkerAssignment,
} from '../services/omda-worker-assignments.js';
import {
  createOmdaWorker,
  listOmdaWorkers,
  revokeOmdaWorker,
  rotateOmdaWorkerToken,
  verifyOmdaWorker,
} from '../services/omda-workers.js';
import { exportOmdaWorkerExecution, listOmdaWorkerExecutions } from '../services/omda-worker-executions.js';
import { exportOmdaWorkerGeneratedArtifact, listOmdaWorkerGeneratedArtifacts } from '../services/omda-worker-generated-artifacts.js';
import { exportOmdaWorkerSitePreview, listOmdaWorkerSitePreviews } from '../services/omda-worker-site-previews.js';
import {
  OMDA_WORKER_APPROVAL_ACTIONS,
  createOmdaWorkerApproval,
  listOmdaWorkerApprovals,
  revokeOmdaWorkerApproval,
  verifyOmdaWorkerApproval,
} from '../services/omda-worker-approvals.js';

export const omdaWorkersRouter = Router();
const REGISTRY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_ID_RE = REGISTRY_ID_RE;
const assignmentSchema = z.object({ sessionId: z.string().regex(SESSION_ID_RE) }).strict();
const createSchema = z.object({ label: z.string().trim().min(1).max(80) }).strict();
const revisionSchema = z.object({ expectedRevision: z.number().int().min(1).max(1_000) }).strict();
const approvalSchema = z.object({
  sessionId: z.string().regex(SESSION_ID_RE),
  action: z.enum(OMDA_WORKER_APPROVAL_ACTIONS),
  ttlSeconds: z.number().int().min(30).max(600).optional(),
}).strict();
const approvalRevisionSchema = z.object({ expectedRevision: z.number().int().min(1).max(2) }).strict();

function ownerId(req: Request): number | null {
  const user = (req as Request & { user?: SessionUser }).user;
  return user && Number.isSafeInteger(user.userId) && user.userId > 0 ? user.userId : null;
}

function privateHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

function parseRegistryId(req: Request, res: Response): string | null {
  const id = String(req.params.id ?? '');
  if (!REGISTRY_ID_RE.test(id)) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Invalid worker registry ID' } });
    return null;
  }
  return id;
}

function parseGeneratedArtifactId(req: Request, res: Response): string | null {
  const id = String(req.params.artifactId ?? '');
  if (!REGISTRY_ID_RE.test(id)) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Invalid generated artifact ID' } });
    return null;
  }
  return id;
}

function parseSitePreviewId(req: Request, res: Response): string | null {
  const id = String(req.params.previewId ?? '');
  if (!REGISTRY_ID_RE.test(id)) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Invalid site preview ID' } });
    return null;
  }
  return id;
}

function parseExecutionId(req: Request, res: Response): string | null {
  const id = String(req.params.executionId ?? '');
  if (!REGISTRY_ID_RE.test(id)) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Invalid worker execution ID' } });
    return null;
  }
  return id;
}

function parseApprovalId(req: Request, res: Response): string | null {
  const id = String(req.params.approvalId ?? '');
  if (!REGISTRY_ID_RE.test(id)) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Invalid worker approval ID' } });
    return null;
  }
  return id;
}

function bodyWithinLimit(req: Request, res: Response): boolean {
  const bytes = Buffer.byteLength(JSON.stringify(req.body ?? {}), 'utf8');
  if (bytes <= 2 * 1024) return true;
  res.status(413).json({ error: { type: 'payload_too_large', message: 'Worker registry request must not exceed 2 KiB' } });
  return false;
}

function fail(res: Response, error: unknown): void {
  if (error instanceof TaskSessionError) {
    res.status(error.status).json({ error: { type: error.code, message: error.message } });
    return;
  }
  res.status(500).json({ error: { type: 'internal_error', message: 'Unable to process worker registry request' } });
}

omdaWorkersRouter.use(privateHeaders);

omdaWorkersRouter.get('/', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  try { res.json(listOmdaWorkers(getDb(), owner)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.post('/', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  if (!bodyWithinLimit(req, res)) return;
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Provide a worker label of 1–80 characters; unknown fields are rejected' } });
    return;
  }
  try { res.status(201).json(createOmdaWorker(getDb(), owner, parsed.data)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/verify', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  try { res.json(verifyOmdaWorker(getDb(), owner, id)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.post('/:id/rotate', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  if (!bodyWithinLimit(req, res)) return;
  const parsed = revisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Provide expectedRevision; unknown fields are rejected' } });
    return;
  }
  try { res.json(rotateOmdaWorkerToken(getDb(), owner, id, parsed.data.expectedRevision)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.post('/:id/revoke', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  if (!bodyWithinLimit(req, res)) return;
  const parsed = revisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Provide expectedRevision; unknown fields are rejected' } });
    return;
  }
  try { res.json(revokeOmdaWorker(getDb(), owner, id, parsed.data.expectedRevision)); } catch (error) { fail(res, error); }
});


omdaWorkersRouter.get('/:id/assignments', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  try { res.json(listOmdaWorkerAssignments(getDb(), owner, id)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.post('/:id/assignments', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  if (!bodyWithinLimit(req, res)) return;
  const parsed = assignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Provide a valid task session UUID; unknown fields are rejected' } });
    return;
  }
  try {
    const result = assignOmdaWorkerToSession(getDb(), owner, id, parsed.data.sessionId);
    res.status(result.created ? 201 : 200).json(result);
  } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/assignments/:sessionId/verify', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  const sessionId = String(req.params.sessionId ?? '');
  if (!SESSION_ID_RE.test(sessionId)) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Invalid task session ID' } });
    return;
  }
  try { res.json(verifyOmdaWorkerAssignment(getDb(), owner, id, sessionId)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.post('/:id/assignments/:sessionId/revoke', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  const sessionId = String(req.params.sessionId ?? '');
  if (!SESSION_ID_RE.test(sessionId)) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Invalid task session ID' } });
    return;
  }
  if (!bodyWithinLimit(req, res)) return;
  const parsed = revisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Provide expectedRevision; unknown fields are rejected' } });
    return;
  }
  try { res.json(revokeOmdaWorkerSessionAssignment(getDb(), owner, id, sessionId, parsed.data.expectedRevision)); }
  catch (error) { fail(res, error); }
});


omdaWorkersRouter.get('/:id/approvals', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  try { res.json(listOmdaWorkerApprovals(getDb(), owner, id)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.post('/:id/approvals', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  if (!bodyWithinLimit(req, res)) return;
  const parsed = approvalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Provide a running session, a supported internal action and an optional TTL from 30 to 600 seconds; unknown fields are rejected' } });
    return;
  }
  try {
    const result = createOmdaWorkerApproval(getDb(), owner, id, parsed.data);
    res.status(result.created ? 201 : 200).json(result);
  } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/approvals/:approvalId/verify', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  const approvalId = parseApprovalId(req, res);
  if (!id || !approvalId) return;
  try { res.json(verifyOmdaWorkerApproval(getDb(), owner, id, approvalId)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.post('/:id/approvals/:approvalId/revoke', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  const approvalId = parseApprovalId(req, res);
  if (!id || !approvalId) return;
  if (!bodyWithinLimit(req, res)) return;
  const parsed = approvalRevisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Provide expectedRevision; unknown fields are rejected' } });
    return;
  }
  try { res.json(revokeOmdaWorkerApproval(getDb(), owner, id, approvalId, parsed.data.expectedRevision)); }
  catch (error) { fail(res, error); }
});


omdaWorkersRouter.get('/:id/generated-artifacts', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  try { res.json(listOmdaWorkerGeneratedArtifacts(getDb(), owner, id)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/generated-artifacts/:artifactId/export', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  const artifactId = parseGeneratedArtifactId(req, res);
  if (!id || !artifactId) return;
  try {
    const bundle = exportOmdaWorkerGeneratedArtifact(getDb(), owner, id, artifactId);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox; default-src \'none\'');
    res.status(200).json(bundle);
  } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/site-previews', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  try { res.json(listOmdaWorkerSitePreviews(getDb(), owner, id)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/site-previews/:previewId/export', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  const previewId = parseSitePreviewId(req, res);
  if (!id || !previewId) return;
  try {
    const bundle = exportOmdaWorkerSitePreview(getDb(), owner, id, previewId);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Security-Policy', 'sandbox; default-src \'none\'');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).json(bundle);
  } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/executions', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  if (!id) return;
  try { res.json(listOmdaWorkerExecutions(getDb(), owner, id)); } catch (error) { fail(res, error); }
});

omdaWorkersRouter.get('/:id/executions/:executionId/export', (req, res) => {
  const owner = ownerId(req);
  if (!owner) { res.status(401).json({ error: { type: 'authentication_error', message: 'Authentication required' } }); return; }
  const id = parseRegistryId(req, res);
  const executionId = parseExecutionId(req, res);
  if (!id || !executionId) return;
  try {
    const bundle = exportOmdaWorkerExecution(getDb(), owner, id, executionId);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="omda-task-preparation-' + executionId + '.json"');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).json(bundle);
  } catch (error) { fail(res, error); }
});
