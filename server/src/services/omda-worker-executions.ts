import { createHash, randomUUID } from 'node:crypto';
import type { Db } from '../db/types.js';
import { TaskSessionError } from '../lib/omda-task-session-core.js';
import { verifyTaskSession } from './omda-task-sessions.js';
import { verifyOmdaWorker, type OmdaWorkerPrincipal } from './omda-workers.js';

export const MAX_RETAINED_OMDA_WORKER_EXECUTIONS_PER_USER = 200;
export const MAX_OMDA_TASK_PREPARATION_ARTIFACT_BYTES = 8 * 1024;
export const MAX_OMDA_WORKER_EXECUTION_LIST_ITEMS = 50;

interface ExecutionRow {
  id: string;
  user_id: number;
  approval_id: string;
  registry_id: string;
  assignment_id: string;
  session_id: string;
  worker_id: string;
  action: 'task.prepare';
  status: 'succeeded';
  artifact_json: string;
  artifact_sha256: string;
  artifact_bytes: number;
  created_at: string;
  completed_at: string;
}

interface TaskSessionRow {
  id: string;
  user_id: number;
  label: string;
  plan_sha256: string;
  status: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface CreateTaskPreparationExecutionInput {
  principal: OmdaWorkerPrincipal;
  sessionId: string;
  approvalId: string;
  assignmentId: string;
  leaseId: string;
  leaseRevision: number;
  consumedAt: string;
}

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function publicExecution(row: ExecutionRow) {
  return {
    id: row.id,
    workerId: row.worker_id,
    sessionId: row.session_id,
    action: row.action,
    status: row.status,
    artifactSha256: row.artifact_sha256,
    artifactBytes: row.artifact_bytes,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

function readArtifact(row: ExecutionRow) {
  const bytes = Buffer.byteLength(row.artifact_json, 'utf8');
  const actualHash = digest(row.artifact_json);
  if (
    bytes !== row.artifact_bytes ||
    bytes > MAX_OMDA_TASK_PREPARATION_ARTIFACT_BYTES ||
    actualHash !== row.artifact_sha256
  ) {
    throw new TaskSessionError(409, 'worker_execution_artifact_invalid', 'Task preparation artifact failed integrity verification');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.artifact_json) as unknown;
  } catch {
    throw new TaskSessionError(409, 'worker_execution_artifact_invalid', 'Task preparation artifact is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TaskSessionError(409, 'worker_execution_artifact_invalid', 'Task preparation artifact must be a JSON object');
  }
  const artifact = parsed as Record<string, unknown>;
  if (artifact.executionId !== row.id || artifact.kind !== 'omda.task-preparation') {
    throw new TaskSessionError(409, 'worker_execution_artifact_invalid', 'Task preparation artifact identity does not match its execution record');
  }
  return {
    execution: publicExecution(row),
    verification: { valid: true, artifactSha256: actualHash, artifactBytes: bytes },
    artifact,
  };
}

function getExecutionRowByApproval(
  db: Db,
  userId: number,
  registryId: string,
  approvalId: string,
): ExecutionRow | undefined {
  return db.prepare(
    'SELECT id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, artifact_json, artifact_sha256, artifact_bytes, created_at, completed_at ' +
    'FROM omda_worker_executions WHERE user_id = ? AND registry_id = ? AND approval_id = ?'
  ).get(userId, registryId, approvalId) as ExecutionRow | undefined;
}

export function getOmdaWorkerExecutionByApproval(
  db: Db,
  userId: number,
  registryId: string,
  approvalId: string,
) {
  const row = getExecutionRowByApproval(db, userId, registryId, approvalId);
  return row ? readArtifact(row) : null;
}

/**
 * Called from the approval-consumption transaction. The approval state change,
 * approval audit event and this immutable local artifact commit atomically.
 */
export function createOmdaTaskPreparationExecution(
  db: Db,
  input: CreateTaskPreparationExecutionInput,
) {
  const session = db.prepare(
    'SELECT id, user_id, label, plan_sha256, status, revision, created_at, updated_at ' +
    'FROM omda_task_sessions WHERE id = ? AND user_id = ?'
  ).get(input.sessionId, input.principal.userId) as TaskSessionRow | undefined;
  if (!session) throw new TaskSessionError(404, 'not_found', 'Task session not found');
  if (session.status !== 'running') {
    throw new TaskSessionError(409, 'session_not_running', 'Task preparation requires a running task session');
  }

  const sessionVerification = verifyTaskSession(db, input.principal.userId, input.sessionId);
  if (!sessionVerification.valid) {
    throw new TaskSessionError(409, 'task_session_ledger_invalid', 'Task session history failed integrity verification');
  }

  const retained = db.prepare(
    'SELECT COUNT(*) AS count FROM omda_worker_executions WHERE user_id = ?'
  ).get(input.principal.userId) as { count: number };
  if (retained.count >= MAX_RETAINED_OMDA_WORKER_EXECUTIONS_PER_USER) {
    throw new TaskSessionError(429, 'worker_execution_retention_limit', 'The account reached its retained execution artifact limit');
  }

  const eventCount = db.prepare(
    'SELECT COUNT(*) AS count FROM omda_task_session_events WHERE session_id = ?'
  ).get(input.sessionId) as { count: number };
  const executionId = randomUUID();
  const manifest = {
    schemaVersion: 1,
    kind: 'omda.task-preparation',
    executionId,
    createdAt: input.consumedAt,
    task: {
      id: session.id,
      label: session.label,
      planSha256: session.plan_sha256,
      status: session.status,
      revision: session.revision,
      createdAt: session.created_at,
      updatedAt: session.updated_at,
    },
    worker: {
      registryId: input.principal.registryId,
      workerId: input.principal.workerId,
      label: input.principal.label,
      registryRevision: input.principal.revision,
    },
    authorization: {
      approvalId: input.approvalId,
      assignmentId: input.assignmentId,
      action: 'task.prepare',
      leaseId: input.leaseId,
      leaseRevision: input.leaseRevision,
      consumedAt: input.consumedAt,
    },
    integrity: {
      taskSessionLedgerValid: true,
      taskSessionEventCount: eventCount.count,
      planContentIncluded: false,
    },
    executionBoundary: {
      providerCalls: 0,
      externalNetwork: false,
      shellExecution: false,
      emailSending: false,
      jobSubmission: false,
      publishing: false,
      deployment: false,
      externalSideEffects: false,
    },
    checklist: [
      {
        id: 'verify-original-plan',
        required: true,
        instruction: 'Retrieve the original plan from its authorized source and verify its SHA-256 against task.planSha256 before relying on its contents.',
      },
      {
        id: 'confirm-required-inputs',
        required: true,
        instruction: 'Confirm all task inputs, ownership and resource limits before any additional work.',
      },
      {
        id: 'review-next-action',
        required: true,
        instruction: 'Request a separate, action-specific human approval before any action beyond local task preparation.',
      },
    ],
    limitations: [
      'The Task Session stores a plan fingerprint, not the original plan body; this packet does not reconstruct or infer missing plan content.',
      'This operation creates a local preparation artifact only. It does not start the task, call a model provider, execute shell commands or cause external side effects.',
    ],
  };
  const artifactJson = JSON.stringify(manifest, null, 2);
  const artifactBytes = Buffer.byteLength(artifactJson, 'utf8');
  if (artifactBytes > MAX_OMDA_TASK_PREPARATION_ARTIFACT_BYTES) {
    throw new TaskSessionError(413, 'worker_execution_artifact_too_large', 'Task preparation artifact exceeds its configured size limit');
  }

  const createdAt = input.consumedAt;
  const row: ExecutionRow = {
    id: executionId,
    user_id: input.principal.userId,
    approval_id: input.approvalId,
    registry_id: input.principal.registryId,
    assignment_id: input.assignmentId,
    session_id: input.sessionId,
    worker_id: input.principal.workerId,
    action: 'task.prepare',
    status: 'succeeded',
    artifact_json: artifactJson,
    artifact_sha256: digest(artifactJson),
    artifact_bytes: artifactBytes,
    created_at: createdAt,
    completed_at: createdAt,
  };
  db.prepare(
    'INSERT INTO omda_worker_executions ' +
    '(id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, artifact_json, artifact_sha256, artifact_bytes, created_at, completed_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    row.id, row.user_id, row.approval_id, row.registry_id, row.assignment_id, row.session_id,
    row.worker_id, row.action, row.status, row.artifact_json, row.artifact_sha256,
    row.artifact_bytes, row.created_at, row.completed_at,
  );
  return readArtifact(row);
}

export function listOmdaWorkerExecutions(db: Db, userId: number, registryId: string) {
  const worker = verifyOmdaWorker(db, userId, registryId);
  if (!worker.valid) {
    throw new TaskSessionError(409, 'worker_ledger_invalid', 'Worker registry history failed integrity verification');
  }
  const rows = db.prepare(
    'SELECT id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, artifact_json, artifact_sha256, artifact_bytes, created_at, completed_at ' +
    'FROM omda_worker_executions WHERE user_id = ? AND registry_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
  ).all(userId, registryId, MAX_OMDA_WORKER_EXECUTION_LIST_ITEMS) as ExecutionRow[];
  return {
    workerId: worker.worker.workerId,
    items: rows.map(row => ({
      execution: publicExecution(row),
      verification: readArtifact(row).verification,
    })),
    maxRetainedExecutions: MAX_RETAINED_OMDA_WORKER_EXECUTIONS_PER_USER,
  };
}

export function exportOmdaWorkerExecution(
  db: Db,
  userId: number,
  registryId: string,
  executionId: string,
) {
  const worker = verifyOmdaWorker(db, userId, registryId);
  if (!worker.valid) {
    throw new TaskSessionError(409, 'worker_ledger_invalid', 'Worker registry history failed integrity verification');
  }
  const row = db.prepare(
    'SELECT id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, artifact_json, artifact_sha256, artifact_bytes, created_at, completed_at ' +
    'FROM omda_worker_executions WHERE id = ? AND user_id = ? AND registry_id = ?'
  ).get(executionId, userId, registryId) as ExecutionRow | undefined;
  if (!row) throw new TaskSessionError(404, 'worker_execution_not_found', 'Worker execution artifact not found');
  return readArtifact(row);
}
