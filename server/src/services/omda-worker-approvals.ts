import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Db } from '../db/types.js';
import { TaskSessionError } from '../lib/omda-task-session-core.js';
import { assertOmdaWorkerSessionAssignment } from './omda-worker-assignments.js';
import { verifyTaskSessionLease } from './omda-task-session-leases.js';
import { verifyOmdaWorker, type OmdaWorkerPrincipal } from './omda-workers.js';
import { createOmdaTaskPreparationExecution, getOmdaWorkerExecutionByApproval } from './omda-worker-executions.js';
import {
  createOmdaWorkerGeneratedArtifact,
  getOmdaWorkerGeneratedArtifactByApproval,
  type OmdaWorkerGeneratedArtifactFormat,
} from './omda-worker-generated-artifacts.js';
import {
  createOmdaWorkerSitePreview,
  getOmdaWorkerSitePreviewByApproval,
  prepareOmdaWorkerSitePreview,
  type OmdaWorkerSiteDefinition,
} from './omda-worker-site-previews.js';

export const OMDA_WORKER_APPROVAL_ACTIONS = [
  'task.prepare',
  'artifact.generate',
  'website.preview',
  'job.draft',
  'email.draft',
] as const;
export type OmdaWorkerApprovalAction = typeof OMDA_WORKER_APPROVAL_ACTIONS[number];
export const MIN_OMDA_WORKER_APPROVAL_TTL_SECONDS = 30;
export const MAX_OMDA_WORKER_APPROVAL_TTL_SECONDS = 600;
export const DEFAULT_OMDA_WORKER_APPROVAL_TTL_SECONDS = 120;
export const MAX_ACTIVE_OMDA_APPROVALS_PER_WORKER = 10;
export const MAX_ACTIVE_OMDA_APPROVALS_PER_SESSION = 20;
export const MAX_RETAINED_OMDA_APPROVALS_PER_USER = 500;
export const MAX_OMDA_APPROVAL_EVENTS = 2;

const ZERO_HASH = '0'.repeat(64);
const ACTION_SET = new Set<string>(OMDA_WORKER_APPROVAL_ACTIONS);

type ApprovalStatus = 'approved' | 'consumed' | 'revoked' | 'expired';
type ApprovalEventAction = 'approved' | 'consumed' | 'revoked' | 'expired';

interface ApprovalRow {
  id: string;
  user_id: number;
  registry_id: string;
  assignment_id: string;
  worker_id: string;
  session_id: string;
  action: OmdaWorkerApprovalAction;
  status: ApprovalStatus;
  revision: number;
  created_at: string;
  updated_at: string;
  expires_at: string;
  consumed_at: string | null;
  revoked_at: string | null;
  expired_at: string | null;
}
interface ApprovalEventRow {
  approval_id: string;
  seq: number;
  action: ApprovalEventAction;
  occurred_at: string;
  expires_at: string;
  previous_hash: string;
  event_hash: string;
}

export interface CreateOmdaWorkerApprovalInput {
  sessionId: string;
  action: OmdaWorkerApprovalAction;
  ttlSeconds?: number;
}
export interface ConsumeOmdaWorkerApprovalInput {
  approvalId: string;
  action: OmdaWorkerApprovalAction;
  leaseId: string;
  leaseToken: string;
  leaseRevision: number;
}

export interface ConsumeOmdaWorkerArtifactGenerationInput extends ConsumeOmdaWorkerApprovalInput {
  fileName: string;
  format: OmdaWorkerGeneratedArtifactFormat;
  content: string;
}

export interface ConsumeOmdaWorkerSitePreviewInput extends ConsumeOmdaWorkerApprovalInput {
  site: OmdaWorkerSiteDefinition;
}

function runTransaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* preserve original failure */ }
    throw error;
  }
}
function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
function assertUser(userId: number): void {
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new TaskSessionError(401, 'authentication_required', 'Authentication required');
  }
}
function validateAction(action: string): asserts action is OmdaWorkerApprovalAction {
  if (!ACTION_SET.has(action)) {
    throw new TaskSessionError(400, 'invalid_approval_action', 'Approval action is not in the supported internal-only allowlist');
  }
}
function validateTtl(ttlSeconds: number | undefined): number {
  const value = ttlSeconds ?? DEFAULT_OMDA_WORKER_APPROVAL_TTL_SECONDS;
  if (!Number.isSafeInteger(value) || value < MIN_OMDA_WORKER_APPROVAL_TTL_SECONDS || value > MAX_OMDA_WORKER_APPROVAL_TTL_SECONDS) {
    throw new TaskSessionError(400, 'invalid_approval_ttl', 'Approval TTL must be between 30 and 600 seconds');
  }
  return value;
}
function hashEvent(input: {
  approvalId: string;
  userId: number;
  registryId: string;
  assignmentId: string;
  workerId: string;
  sessionId: string;
  action: OmdaWorkerApprovalAction;
  seq: number;
  eventAction: ApprovalEventAction;
  occurredAt: string;
  expiresAt: string;
  previousHash: string;
}): string {
  return digest(JSON.stringify(input));
}
function getOwnedWorker(db: Db, userId: number, registryId: string, requireActive: boolean) {
  const result = verifyOmdaWorker(db, userId, registryId);
  if (!result.valid) {
    throw new TaskSessionError(409, 'worker_ledger_invalid', 'Worker registry history failed integrity verification');
  }
  if (requireActive && result.worker.status !== 'active') {
    throw new TaskSessionError(409, 'worker_not_active', 'Only an active worker can receive approvals');
  }
  return result.worker;
}
function getOwnedSession(db: Db, userId: number, sessionId: string): { id: string; status: string } {
  const row = db.prepare(
    'SELECT id, status FROM omda_task_sessions WHERE id = ? AND user_id = ?'
  ).get(sessionId, userId) as { id: string; status: string } | undefined;
  if (!row) throw new TaskSessionError(404, 'not_found', 'Task session not found');
  return row;
}
function getApprovalRow(db: Db, userId: number, registryId: string, approvalId: string): ApprovalRow {
  const row = db.prepare(
    'SELECT id, user_id, registry_id, assignment_id, worker_id, session_id, action, status, revision, created_at, updated_at, expires_at, consumed_at, revoked_at, expired_at ' +
    'FROM omda_worker_approvals WHERE id = ? AND user_id = ? AND registry_id = ?'
  ).get(approvalId, userId, registryId) as ApprovalRow | undefined;
  if (!row) throw new TaskSessionError(404, 'worker_approval_not_found', 'Worker approval not found');
  return row;
}
function getApprovalEvents(db: Db, approvalId: string): ApprovalEventRow[] {
  return db.prepare(
    'SELECT approval_id, seq, action, occurred_at, expires_at, previous_hash, event_hash ' +
    'FROM omda_worker_approval_events WHERE approval_id = ? ORDER BY seq ASC LIMIT ?'
  ).all(approvalId, MAX_OMDA_APPROVAL_EVENTS + 1) as ApprovalEventRow[];
}
function verifyApprovalRow(db: Db, row: ApprovalRow) {
  const events = getApprovalEvents(db, row.id);
  if (events.length === 0 || events.length > MAX_OMDA_APPROVAL_EVENTS || events.length !== row.revision) {
    return { valid: false, reason: 'event_count_mismatch', eventCount: events.length, lastHash: events.at(-1)?.event_hash ?? null };
  }
  let previousHash = ZERO_HASH;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]!;
    if (event.approval_id !== row.id || event.seq !== index || event.previous_hash !== previousHash || event.expires_at !== row.expires_at) {
      return { valid: false, reason: 'event_order_mismatch', eventCount: events.length, lastHash: events.at(-1)?.event_hash ?? null };
    }
    const expected = hashEvent({
      approvalId: row.id,
      userId: row.user_id,
      registryId: row.registry_id,
      assignmentId: row.assignment_id,
      workerId: row.worker_id,
      sessionId: row.session_id,
      action: row.action,
      seq: event.seq,
      eventAction: event.action,
      occurredAt: event.occurred_at,
      expiresAt: event.expires_at,
      previousHash: event.previous_hash,
    });
    if (expected !== event.event_hash) {
      return { valid: false, reason: 'event_hash_mismatch', eventCount: events.length, lastHash: event.event_hash };
    }
    if (index === 0 && event.action !== 'approved') {
      return { valid: false, reason: 'approval_creation_event_missing', eventCount: events.length, lastHash: event.event_hash };
    }
    previousHash = event.event_hash;
  }
  const last = events[events.length - 1]!;
  const stateMatches =
    (row.status === 'approved' && row.revision === 1 && last.action === 'approved' && row.consumed_at === null && row.revoked_at === null && row.expired_at === null) ||
    (row.status === 'consumed' && row.revision === 2 && last.action === 'consumed' && row.consumed_at !== null) ||
    (row.status === 'revoked' && row.revision === 2 && last.action === 'revoked' && row.revoked_at !== null) ||
    (row.status === 'expired' && row.revision === 2 && last.action === 'expired' && row.expired_at !== null);
  if (!stateMatches) {
    return { valid: false, reason: 'approval_status_mismatch', eventCount: events.length, lastHash: previousHash };
  }
  return { valid: true, reason: null, eventCount: events.length, lastHash: previousHash };
}
function assertValidApproval(db: Db, row: ApprovalRow): void {
  if (!verifyApprovalRow(db, row).valid) {
    throw new TaskSessionError(409, 'worker_approval_invalid', 'Worker approval history failed integrity verification');
  }
}
function appendEvent(db: Db, row: ApprovalRow, action: ApprovalEventAction, occurredAt: string): void {
  const last = db.prepare(
    'SELECT seq, event_hash FROM omda_worker_approval_events WHERE approval_id = ? ORDER BY seq DESC LIMIT 1'
  ).get(row.id) as { seq: number; event_hash: string } | undefined;
  const seq = last ? last.seq + 1 : 0;
  if (seq >= MAX_OMDA_APPROVAL_EVENTS) {
    throw new TaskSessionError(409, 'worker_approval_event_limit', 'This approval reached its audit event limit');
  }
  const input = {
    approvalId: row.id,
    userId: row.user_id,
    registryId: row.registry_id,
    assignmentId: row.assignment_id,
    workerId: row.worker_id,
    sessionId: row.session_id,
    action: row.action,
    seq,
    eventAction: action,
    occurredAt,
    expiresAt: row.expires_at,
    previousHash: last?.event_hash ?? ZERO_HASH,
  };
  db.prepare(
    'INSERT INTO omda_worker_approval_events (approval_id, seq, action, occurred_at, expires_at, previous_hash, event_hash) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(row.id, seq, action, occurredAt, row.expires_at, input.previousHash, hashEvent(input));
}
function publicApproval(row: ApprovalRow, nowMs = Date.now()) {
  const expiryMs = Date.parse(row.expires_at);
  return {
    id: row.id,
    workerId: row.worker_id,
    assignmentId: row.assignment_id,
    sessionId: row.session_id,
    action: row.action,
    status: row.status,
    expired: row.status === 'approved' && Number.isFinite(expiryMs) && expiryMs <= nowMs,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    revokedAt: row.revoked_at,
    expiredAt: row.expired_at,
  };
}
function principalFor(worker: { workerId: string; label: string; revision: number }, userId: number, registryId: string): OmdaWorkerPrincipal {
  return { registryId, workerId: worker.workerId, userId, label: worker.label, revision: worker.revision };
}
function expireOverdueApprovals(db: Db, userId: number, now: Date, registryId?: string): void {
  const sql =
    'SELECT id, user_id, registry_id, assignment_id, worker_id, session_id, action, status, revision, created_at, updated_at, expires_at, consumed_at, revoked_at, expired_at ' +
    'FROM omda_worker_approvals WHERE user_id = ? AND status = \'approved\' AND expires_at <= ? ' +
    (registryId ? 'AND registry_id = ? ' : '') +
    'ORDER BY expires_at ASC LIMIT ?';
  const params = registryId
    ? [userId, now.toISOString(), registryId, MAX_RETAINED_OMDA_APPROVALS_PER_USER + 1]
    : [userId, now.toISOString(), MAX_RETAINED_OMDA_APPROVALS_PER_USER + 1];
  const rows = db.prepare(sql).all(...params) as ApprovalRow[];
  if (rows.length > MAX_RETAINED_OMDA_APPROVALS_PER_USER) {
    throw new TaskSessionError(409, 'worker_approval_limit_invalid', 'Expired approval backlog exceeded its configured retention bound');
  }
  for (const row of rows) {
    assertValidApproval(db, row);
    db.prepare(
      'UPDATE omda_worker_approvals SET status = \'expired\', revision = 2, updated_at = ?, expired_at = ? WHERE id = ? AND status = \'approved\' AND revision = 1'
    ).run(now.toISOString(), now.toISOString(), row.id);
    appendEvent(db, row, 'expired', now.toISOString());
  }
}
function leaseTokenMatches(token: string, expectedHash: string | null): boolean {
  if (!expectedHash || !/^[a-f0-9]{64}$/.test(expectedHash) || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const actual = Buffer.from(digest(token), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return timingSafeEqual(actual, expected);
}
function assertCurrentWorkerLease(
  db: Db,
  principal: OmdaWorkerPrincipal,
  sessionId: string,
  input: ConsumeOmdaWorkerApprovalInput,
  now: Date,
): void {
  const verification = verifyTaskSessionLease(db, principal.userId, sessionId);
  if (!verification.valid) {
    throw new TaskSessionError(409, 'lease_ledger_invalid', 'Task session lease history failed integrity verification');
  }
  const row = db.prepare(
    'SELECT l.lease_id, l.worker_id, l.token_hash, l.status, l.revision, l.expires_at ' +
    'FROM omda_task_session_leases l JOIN omda_task_sessions s ON s.id = l.session_id ' +
    'WHERE l.session_id = ? AND s.user_id = ?'
  ).get(sessionId, principal.userId) as {
    lease_id: string; worker_id: string; token_hash: string | null; status: string; revision: number; expires_at: string;
  } | undefined;
  if (!row || row.status !== 'active' || row.lease_id !== input.leaseId) {
    throw new TaskSessionError(409, 'lease_not_active', 'An active worker lease is required to consume an approval');
  }
  const expiresMs = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= now.getTime()) {
    throw new TaskSessionError(409, 'lease_expired', 'The worker lease has expired');
  }
  if (row.worker_id !== principal.workerId) {
    throw new TaskSessionError(403, 'lease_worker_mismatch', 'The authenticated worker does not own this lease');
  }
  if (row.revision !== input.leaseRevision) {
    throw new TaskSessionError(409, 'lease_revision_conflict', 'Inspect the current lease before consuming an approval');
  }
  if (!leaseTokenMatches(input.leaseToken, row.token_hash)) {
    throw new TaskSessionError(403, 'lease_token_invalid', 'The worker lease token is invalid');
  }
}

export function createOmdaWorkerApproval(
  db: Db,
  userId: number,
  registryId: string,
  input: CreateOmdaWorkerApprovalInput,
  now = new Date(),
) {
  assertUser(userId);
  validateAction(input.action);
  const ttlSeconds = validateTtl(input.ttlSeconds);
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1_000).toISOString();
  let result: { row: ApprovalRow; created: boolean } | undefined;
  runTransaction(db, () => {
    const worker = getOwnedWorker(db, userId, registryId, true);
    const session = getOwnedSession(db, userId, input.sessionId);
    if (session.status !== 'running') {
      throw new TaskSessionError(409, 'session_not_running', 'Approvals can only be granted for running task sessions');
    }
    assertOmdaWorkerSessionAssignment(db, principalFor(worker, userId, registryId), input.sessionId);
    const assignment = db.prepare(
      'SELECT id FROM omda_worker_session_assignments WHERE user_id = ? AND registry_id = ? AND session_id = ? AND status = \'active\''
    ).get(userId, registryId, input.sessionId) as { id: string } | undefined;
    if (!assignment) throw new TaskSessionError(403, 'worker_assignment_required', 'An active worker assignment is required');
    expireOverdueApprovals(db, userId, now);
    const existing = db.prepare(
      'SELECT id, user_id, registry_id, assignment_id, worker_id, session_id, action, status, revision, created_at, updated_at, expires_at, consumed_at, revoked_at, expired_at ' +
      'FROM omda_worker_approvals WHERE user_id = ? AND registry_id = ? AND session_id = ? AND action = ? AND status = \'approved\' LIMIT 1'
    ).get(userId, registryId, input.sessionId, input.action) as ApprovalRow | undefined;
    if (existing) {
      assertValidApproval(db, existing);
      if (existing.assignment_id === assignment.id) {
        result = { row: existing, created: false };
        return;
      }
      db.prepare(
        'UPDATE omda_worker_approvals SET status = \'revoked\', revision = 2, updated_at = ?, revoked_at = ? WHERE id = ? AND status = \'approved\' AND revision = 1'
      ).run(nowIso, nowIso, existing.id);
      appendEvent(db, existing, 'revoked', nowIso);
    }
    const retained = db.prepare('SELECT COUNT(*) AS count FROM omda_worker_approvals WHERE user_id = ?').get(userId) as { count: number };
    if (retained.count >= MAX_RETAINED_OMDA_APPROVALS_PER_USER) {
      throw new TaskSessionError(429, 'worker_approval_retention_limit', 'The account reached its retained approval limit');
    }
    const activeForWorker = db.prepare(
      'SELECT COUNT(*) AS count FROM omda_worker_approvals WHERE registry_id = ? AND status = \'approved\''
    ).get(registryId) as { count: number };
    if (activeForWorker.count >= MAX_ACTIVE_OMDA_APPROVALS_PER_WORKER) {
      throw new TaskSessionError(429, 'worker_approval_worker_limit', 'This worker reached its active approval limit');
    }
    const activeForSession = db.prepare(
      'SELECT COUNT(*) AS count FROM omda_worker_approvals WHERE session_id = ? AND status = \'approved\''
    ).get(input.sessionId) as { count: number };
    if (activeForSession.count >= MAX_ACTIVE_OMDA_APPROVALS_PER_SESSION) {
      throw new TaskSessionError(429, 'worker_approval_session_limit', 'This task session reached its active approval limit');
    }
    const row: ApprovalRow = {
      id: randomUUID(),
      user_id: userId,
      registry_id: registryId,
      assignment_id: assignment.id,
      worker_id: worker.workerId,
      session_id: input.sessionId,
      action: input.action,
      status: 'approved',
      revision: 1,
      created_at: nowIso,
      updated_at: nowIso,
      expires_at: expiresAt,
      consumed_at: null,
      revoked_at: null,
      expired_at: null,
    };
    db.prepare(
      'INSERT INTO omda_worker_approvals (id, user_id, registry_id, assignment_id, worker_id, session_id, action, status, revision, created_at, updated_at, expires_at, consumed_at, revoked_at, expired_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, \'approved\', 1, ?, ?, ?, NULL, NULL, NULL)'
    ).run(row.id, userId, registryId, assignment.id, worker.workerId, input.sessionId, input.action, nowIso, nowIso, expiresAt);
    appendEvent(db, row, 'approved', nowIso);
    result = { row, created: true };
  });
  if (!result) throw new TaskSessionError(500, 'worker_approval_create_failed', 'Unable to create worker approval');
  return {
    approval: publicApproval(result.row, now.getTime()),
    verification: verifyApprovalRow(db, result.row),
    created: result.created,
    ttlSeconds: result.created ? ttlSeconds : Math.max(0, Math.floor((Date.parse(result.row.expires_at) - now.getTime()) / 1_000)),
  };
}

export function listOmdaWorkerApprovals(db: Db, userId: number, registryId: string, now = new Date()) {
  assertUser(userId);
  const worker = getOwnedWorker(db, userId, registryId, false);
  runTransaction(db, () => expireOverdueApprovals(db, userId, now, registryId));
  const rows = db.prepare(
    'SELECT id, user_id, registry_id, assignment_id, worker_id, session_id, action, status, revision, created_at, updated_at, expires_at, consumed_at, revoked_at, expired_at ' +
    'FROM omda_worker_approvals WHERE user_id = ? AND registry_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?'
  ).all(userId, registryId, MAX_RETAINED_OMDA_APPROVALS_PER_USER + 1) as ApprovalRow[];
  if (rows.length > MAX_RETAINED_OMDA_APPROVALS_PER_USER) {
    throw new TaskSessionError(409, 'worker_approval_history_over_limit', 'Worker approval history exceeded its configured limit');
  }
  return {
    workerId: worker.workerId,
    items: rows.map(row => ({ approval: publicApproval(row, now.getTime()), verification: verifyApprovalRow(db, row) })),
    maxActiveApprovals: MAX_ACTIVE_OMDA_APPROVALS_PER_WORKER,
  };
}

export function verifyOmdaWorkerApproval(db: Db, userId: number, registryId: string, approvalId: string) {
  assertUser(userId);
  getOwnedWorker(db, userId, registryId, false);
  const row = getApprovalRow(db, userId, registryId, approvalId);
  return { approval: publicApproval(row), ...verifyApprovalRow(db, row) };
}

export function revokeOmdaWorkerApproval(
  db: Db,
  userId: number,
  registryId: string,
  approvalId: string,
  expectedRevision: number,
  now = new Date(),
) {
  assertUser(userId);
  let updated: ApprovalRow | undefined;
  runTransaction(db, () => {
    getOwnedWorker(db, userId, registryId, false);
    expireOverdueApprovals(db, userId, now, registryId);
    const row = getApprovalRow(db, userId, registryId, approvalId);
    assertValidApproval(db, row);
    if (row.status !== 'approved') {
      throw new TaskSessionError(409, 'worker_approval_not_active', 'Only an unconsumed approval can be revoked');
    }
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== row.revision) {
      throw new TaskSessionError(409, 'worker_approval_revision_conflict', 'Worker approval changed; reload before retrying');
    }
    db.prepare(
      'UPDATE omda_worker_approvals SET status = \'revoked\', revision = 2, updated_at = ?, revoked_at = ? WHERE id = ? AND revision = 1 AND status = \'approved\''
    ).run(now.toISOString(), now.toISOString(), row.id);
    appendEvent(db, row, 'revoked', now.toISOString());
    updated = { ...row, status: 'revoked', revision: 2, updated_at: now.toISOString(), revoked_at: now.toISOString() };
  });
  if (!updated) throw new TaskSessionError(500, 'worker_approval_revoke_failed', 'Unable to revoke worker approval');
  return { approval: publicApproval(updated, now.getTime()), verification: verifyApprovalRow(db, updated) };
}

type ApprovalConsumptionResult = {
  row?: ApprovalRow;
  error?: TaskSessionError;
  execution?: ReturnType<typeof createOmdaTaskPreparationExecution>;
  generatedArtifact?: ReturnType<typeof createOmdaWorkerGeneratedArtifact>;
  sitePreview?: ReturnType<typeof createOmdaWorkerSitePreview>;
  replayed?: boolean;
};

function consumeOmdaWorkerApprovalInternal(
  db: Db,
  principal: OmdaWorkerPrincipal,
  sessionId: string,
  input: ConsumeOmdaWorkerApprovalInput,
  now: Date,
  prepareTask: boolean,
  generatedArtifactInput?: Pick<ConsumeOmdaWorkerArtifactGenerationInput, 'fileName' | 'format' | 'content'>,
  sitePreviewInput?: ReturnType<typeof prepareOmdaWorkerSitePreview>,
) {
  if (prepareTask && input.action !== 'task.prepare') {
    throw new TaskSessionError(400, 'worker_execution_action_unsupported', 'The task preparation handler only supports task.prepare');
  }
  if (input.action === 'task.prepare' && !prepareTask) {
    throw new TaskSessionError(400, 'worker_execution_action_unsupported', 'Use the task preparation handler for task.prepare');
  }
  if (input.action === 'artifact.generate' && !generatedArtifactInput) {
    throw new TaskSessionError(400, 'worker_execution_action_unsupported', 'A bounded file payload is required for artifact.generate');
  }
  if (generatedArtifactInput && input.action !== 'artifact.generate') {
    throw new TaskSessionError(400, 'worker_execution_action_unsupported', 'File generation payloads require artifact.generate approval');
  }
  if (input.action === 'website.preview' && !sitePreviewInput) {
    throw new TaskSessionError(400, 'worker_execution_action_unsupported', 'A bounded site definition is required for website.preview');
  }
  if (sitePreviewInput && input.action !== 'website.preview') {
    throw new TaskSessionError(400, 'worker_execution_action_unsupported', 'Site preview payloads require website.preview approval');
  }
  let result: ApprovalConsumptionResult | undefined;
  runTransaction(db, () => {
    const session = getOwnedSession(db, principal.userId, sessionId);
    if (session.status !== 'running') {
      throw new TaskSessionError(409, 'session_not_running', 'A running task session is required to consume an approval');
    }
    assertOmdaWorkerSessionAssignment(db, principal, sessionId);
    assertCurrentWorkerLease(db, principal, sessionId, input, now);
    const row = getApprovalRow(db, principal.userId, principal.registryId, input.approvalId);
    if (row.worker_id !== principal.workerId || row.session_id !== sessionId) {
      throw new TaskSessionError(404, 'worker_approval_not_found', 'Worker approval not found');
    }
    const currentAssignment = db.prepare(
      'SELECT id FROM omda_worker_session_assignments WHERE user_id = ? AND registry_id = ? AND session_id = ? AND status = \'active\''
    ).get(principal.userId, principal.registryId, sessionId) as { id: string } | undefined;
    if (!currentAssignment || currentAssignment.id !== row.assignment_id) {
      throw new TaskSessionError(409, 'worker_approval_assignment_changed', 'The approval was bound to a previous assignment and is no longer usable');
    }
    assertValidApproval(db, row);
    if (row.action !== input.action) {
      throw new TaskSessionError(403, 'worker_approval_action_mismatch', 'The approval does not authorize this action');
    }
    if (prepareTask && row.status === 'consumed' && row.action === 'task.prepare') {
      const priorExecution = getOmdaWorkerExecutionByApproval(db, principal.userId, principal.registryId, row.id);
      if (priorExecution) {
        result = { row, execution: priorExecution, replayed: true };
        return;
      }
    }
    if (generatedArtifactInput && row.status === 'consumed' && row.action === 'artifact.generate') {
      const priorArtifact = getOmdaWorkerGeneratedArtifactByApproval(db, principal.userId, principal.registryId, row.id);
      if (priorArtifact) {
        if (
          priorArtifact.artifact.fileName !== generatedArtifactInput.fileName ||
          priorArtifact.artifact.format !== generatedArtifactInput.format ||
          priorArtifact.verification.contentSha256 !== digest(generatedArtifactInput.content)
        ) {
          throw new TaskSessionError(409, 'generated_artifact_replay_conflict', 'This approval already created a different artifact; use a new approval for new content');
        }
        result = { row, generatedArtifact: priorArtifact, replayed: true };
        return;
      }
    }
    if (sitePreviewInput && row.status === 'consumed' && row.action === 'website.preview') {
      const priorPreview = getOmdaWorkerSitePreviewByApproval(db, principal.userId, principal.registryId, row.id);
      if (priorPreview) {
        if (priorPreview.verification.contentSha256 !== sitePreviewInput.contentSha256) {
          throw new TaskSessionError(409, 'site_preview_replay_conflict', 'This approval already created a different site preview; use a new approval for changed content');
        }
        result = { row, sitePreview: priorPreview, replayed: true };
        return;
      }
    }
    if (row.status !== 'approved') {
      throw new TaskSessionError(409, 'worker_approval_not_active', 'Approval is already consumed, revoked or expired');
    }
    const expiryMs = Date.parse(row.expires_at);
    if (!Number.isFinite(expiryMs)) {
      throw new TaskSessionError(409, 'worker_approval_state_invalid', 'Approval expiry is invalid');
    }
    if (expiryMs <= now.getTime()) {
      db.prepare(
        'UPDATE omda_worker_approvals SET status = \'expired\', revision = 2, updated_at = ?, expired_at = ? WHERE id = ? AND status = \'approved\' AND revision = 1'
      ).run(now.toISOString(), now.toISOString(), row.id);
      appendEvent(db, row, 'expired', now.toISOString());
      result = { error: new TaskSessionError(410, 'worker_approval_expired', 'The human approval has expired') };
      return;
    }
    db.prepare(
      'UPDATE omda_worker_approvals SET status = \'consumed\', revision = 2, updated_at = ?, consumed_at = ? WHERE id = ? AND status = \'approved\' AND revision = 1'
    ).run(now.toISOString(), now.toISOString(), row.id);
    appendEvent(db, row, 'consumed', now.toISOString());
    const execution = prepareTask
      ? createOmdaTaskPreparationExecution(db, {
          principal,
          sessionId,
          approvalId: row.id,
          assignmentId: row.assignment_id,
          leaseId: input.leaseId,
          leaseRevision: input.leaseRevision,
          consumedAt: now.toISOString(),
        })
      : undefined;
    const generatedArtifact = generatedArtifactInput
      ? createOmdaWorkerGeneratedArtifact(db, {
          principal,
          sessionId,
          approvalId: row.id,
          assignmentId: row.assignment_id,
          fileName: generatedArtifactInput.fileName,
          format: generatedArtifactInput.format,
          content: generatedArtifactInput.content,
          createdAt: now.toISOString(),
        })
      : undefined;
    const sitePreview = sitePreviewInput
      ? createOmdaWorkerSitePreview(db, {
          principal,
          sessionId,
          approvalId: row.id,
          assignmentId: row.assignment_id,
          prepared: sitePreviewInput,
          createdAt: now.toISOString(),
        })
      : undefined;
    result = {
      row: { ...row, status: 'consumed', revision: 2, updated_at: now.toISOString(), consumed_at: now.toISOString() },
      execution,
      generatedArtifact,
      sitePreview,
      replayed: false,
    };
  });
  if (!result) throw new TaskSessionError(500, 'worker_approval_consume_failed', 'Unable to process worker approval');
  if (result.error) throw result.error;
  if (!result.row) throw new TaskSessionError(500, 'worker_approval_consume_failed', 'Unable to process worker approval');
  return {
    approval: publicApproval(result.row, now.getTime()),
    decision: 'approved_and_consumed' as const,
    executionStarted: false as const,
    effect: result.sitePreview
      ? 'static_site_preview_created' as const
      : result.generatedArtifact ? 'downloadable_artifact_created' as const
        : result.execution ? 'internal_artifact_created' as const : 'none' as const,
    ...(result.execution ? {
      execution: result.execution.execution,
      verification: result.execution.verification,
      artifact: result.execution.artifact,
      replayed: Boolean(result.replayed),
    } : {}),
    ...(result.generatedArtifact ? {
      generatedArtifact: result.generatedArtifact.artifact,
      generatedArtifactVerification: result.generatedArtifact.verification,
      replayed: Boolean(result.replayed),
    } : {}),
    ...(result.sitePreview ? {
      sitePreview: result.sitePreview.preview,
      sitePreviewVerification: result.sitePreview.verification,
      replayed: Boolean(result.replayed),
    } : {}),
  };
}

export function consumeOmdaWorkerApproval(
  db: Db,
  principal: OmdaWorkerPrincipal,
  sessionId: string,
  input: ConsumeOmdaWorkerApprovalInput,
  now = new Date(),
) {
  return consumeOmdaWorkerApprovalInternal(db, principal, sessionId, input, now, false);
}

export function executeOmdaWorkerTaskPreparation(
  db: Db,
  principal: OmdaWorkerPrincipal,
  sessionId: string,
  input: ConsumeOmdaWorkerApprovalInput,
  now = new Date(),
) {
  return consumeOmdaWorkerApprovalInternal(db, principal, sessionId, input, now, true);
}

export function executeOmdaWorkerArtifactGeneration(
  db: Db,
  principal: OmdaWorkerPrincipal,
  sessionId: string,
  input: ConsumeOmdaWorkerArtifactGenerationInput,
  now = new Date(),
) {
  return consumeOmdaWorkerApprovalInternal(db, principal, sessionId, input, now, false, {
    fileName: input.fileName,
    format: input.format,
    content: input.content,
  });
}


export function executeOmdaWorkerSitePreview(
  db: Db,
  principal: OmdaWorkerPrincipal,
  sessionId: string,
  input: ConsumeOmdaWorkerSitePreviewInput,
  now = new Date(),
) {
  const prepared = prepareOmdaWorkerSitePreview(input.site);
  return consumeOmdaWorkerApprovalInternal(db, principal, sessionId, input, now, false, undefined, prepared);
}
