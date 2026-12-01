import { createHash, randomUUID } from 'node:crypto';
import type { Db } from '../db/types.js';
import { TaskSessionError } from '../lib/omda-task-session-core.js';
import { verifyOmdaWorker } from './omda-workers.js';

export const MAX_OMDA_GENERATED_ARTIFACT_BYTES = 64 * 1024;
export const MAX_RETAINED_OMDA_GENERATED_ARTIFACTS_PER_USER = 200;
export const MAX_OMDA_GENERATED_ARTIFACT_LIST_ITEMS = 50;

export type OmdaWorkerGeneratedArtifactFormat = 'txt' | 'md' | 'json';

const FORMAT_META: Record<OmdaWorkerGeneratedArtifactFormat, { mimeType: string; extension: string }> = {
  txt: { mimeType: 'text/plain; charset=utf-8', extension: '.txt' },
  md: { mimeType: 'text/markdown; charset=utf-8', extension: '.md' },
  json: { mimeType: 'application/json; charset=utf-8', extension: '.json' },
};

interface GeneratedArtifactRow {
  id: string;
  user_id: number;
  approval_id: string;
  registry_id: string;
  assignment_id: string;
  session_id: string;
  worker_id: string;
  action: 'artifact.generate';
  status: 'succeeded';
  file_name: string;
  format: OmdaWorkerGeneratedArtifactFormat;
  mime_type: string;
  content: string;
  content_sha256: string;
  content_bytes: number;
  created_at: string;
  completed_at: string;
}

export interface CreateOmdaWorkerGeneratedArtifactInput {
  principal: {
    userId: number;
    registryId: string;
    workerId: string;
  };
  sessionId: string;
  approvalId: string;
  assignmentId: string;
  fileName: string;
  format: OmdaWorkerGeneratedArtifactFormat;
  content: string;
  createdAt: string;
}

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function validFileName(fileName: string, format: OmdaWorkerGeneratedArtifactFormat): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(fileName)
    && !fileName.includes('..')
    && fileName.toLowerCase().endsWith(FORMAT_META[format].extension);
}

function validateContent(fileName: string, format: string, content: string): asserts format is OmdaWorkerGeneratedArtifactFormat {
  if (typeof format !== 'string' || !Object.hasOwn(FORMAT_META, format)) {
    throw new TaskSessionError(400, 'generated_artifact_format_invalid', 'Only txt, md and json artifacts are supported');
  }
  const typedFormat = format as OmdaWorkerGeneratedArtifactFormat;
  if (typeof fileName !== 'string' || !validFileName(fileName, typedFormat)) {
    throw new TaskSessionError(400, 'generated_artifact_filename_invalid', 'Use a safe filename with the matching .txt, .md or .json extension');
  }
  if (typeof content !== 'string' || content.length === 0) {
    throw new TaskSessionError(400, 'generated_artifact_content_empty', 'Generated artifact content must not be empty');
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(content)) {
    throw new TaskSessionError(400, 'generated_artifact_control_character', 'Generated artifact contains unsupported control characters');
  }
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > MAX_OMDA_GENERATED_ARTIFACT_BYTES) {
    throw new TaskSessionError(413, 'generated_artifact_too_large', 'Generated artifact must not exceed 64 KiB');
  }
  if (typedFormat === 'json') {
    try {
      JSON.parse(content);
    } catch {
      throw new TaskSessionError(400, 'generated_artifact_json_invalid', 'JSON artifacts must contain valid JSON');
    }
  }
}

function publicArtifact(row: GeneratedArtifactRow) {
  return {
    id: row.id,
    workerId: row.worker_id,
    sessionId: row.session_id,
    fileName: row.file_name,
    format: row.format,
    mimeType: row.mime_type,
    contentSha256: row.content_sha256,
    contentBytes: row.content_bytes,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

function readArtifact(row: GeneratedArtifactRow) {
  const formatMeta = FORMAT_META[row.format];
  const bytes = Buffer.byteLength(row.content, 'utf8');
  const actualHash = digest(row.content);
  if (
    !formatMeta ||
    row.mime_type !== formatMeta.mimeType ||
    !validFileName(row.file_name, row.format) ||
    bytes !== row.content_bytes ||
    bytes < 1 ||
    bytes > MAX_OMDA_GENERATED_ARTIFACT_BYTES ||
    actualHash !== row.content_sha256
  ) {
    throw new TaskSessionError(409, 'generated_artifact_integrity_invalid', 'Generated artifact failed integrity verification');
  }
  if (row.format === 'json') {
    try {
      JSON.parse(row.content);
    } catch {
      throw new TaskSessionError(409, 'generated_artifact_integrity_invalid', 'Generated JSON artifact is no longer valid JSON');
    }
  }
  return {
    artifact: publicArtifact(row),
    verification: { valid: true, contentSha256: actualHash, contentBytes: bytes },
    content: row.content,
  };
}

function getByApprovalRow(db: Db, userId: number, registryId: string, approvalId: string): GeneratedArtifactRow | undefined {
  return db.prepare(
    'SELECT id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, file_name, format, mime_type, content, content_sha256, content_bytes, created_at, completed_at ' +
    'FROM omda_worker_generated_artifacts WHERE user_id = ? AND registry_id = ? AND approval_id = ?'
  ).get(userId, registryId, approvalId) as GeneratedArtifactRow | undefined;
}

export function createOmdaWorkerGeneratedArtifact(db: Db, input: CreateOmdaWorkerGeneratedArtifactInput) {
  validateContent(input.fileName, input.format, input.content);
  const retained = db.prepare(
    'SELECT COUNT(*) AS count FROM omda_worker_generated_artifacts WHERE user_id = ?'
  ).get(input.principal.userId) as { count: number };
  if (retained.count >= MAX_RETAINED_OMDA_GENERATED_ARTIFACTS_PER_USER) {
    throw new TaskSessionError(429, 'generated_artifact_retention_limit', 'The account reached its retained generated-artifact limit');
  }

  const meta = FORMAT_META[input.format];
  const bytes = Buffer.byteLength(input.content, 'utf8');
  const row: GeneratedArtifactRow = {
    id: randomUUID(),
    user_id: input.principal.userId,
    approval_id: input.approvalId,
    registry_id: input.principal.registryId,
    assignment_id: input.assignmentId,
    session_id: input.sessionId,
    worker_id: input.principal.workerId,
    action: 'artifact.generate',
    status: 'succeeded',
    file_name: input.fileName,
    format: input.format,
    mime_type: meta.mimeType,
    content: input.content,
    content_sha256: digest(input.content),
    content_bytes: bytes,
    created_at: input.createdAt,
    completed_at: input.createdAt,
  };
  db.prepare(
    'INSERT INTO omda_worker_generated_artifacts ' +
    '(id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, file_name, format, mime_type, content, content_sha256, content_bytes, created_at, completed_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    row.id, row.user_id, row.approval_id, row.registry_id, row.assignment_id, row.session_id,
    row.worker_id, row.action, row.status, row.file_name, row.format, row.mime_type,
    row.content, row.content_sha256, row.content_bytes, row.created_at, row.completed_at,
  );
  const result = readArtifact(row);
  return { artifact: result.artifact, verification: result.verification };
}

export function getOmdaWorkerGeneratedArtifactByApproval(db: Db, userId: number, registryId: string, approvalId: string) {
  const row = getByApprovalRow(db, userId, registryId, approvalId);
  if (!row) return null;
  const result = readArtifact(row);
  return { artifact: result.artifact, verification: result.verification };
}

export function listOmdaWorkerGeneratedArtifacts(db: Db, userId: number, registryId: string) {
  const worker = verifyOmdaWorker(db, userId, registryId);
  if (!worker.valid) {
    throw new TaskSessionError(409, 'worker_ledger_invalid', 'Worker registry history failed integrity verification');
  }
  const rows = db.prepare(
    'SELECT id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, file_name, format, mime_type, content, content_sha256, content_bytes, created_at, completed_at ' +
    'FROM omda_worker_generated_artifacts WHERE user_id = ? AND registry_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
  ).all(userId, registryId, MAX_OMDA_GENERATED_ARTIFACT_LIST_ITEMS) as GeneratedArtifactRow[];
  return {
    workerId: worker.worker.workerId,
    items: rows.map(row => {
      const result = readArtifact(row);
      return { artifact: result.artifact, verification: result.verification };
    }),
    maxRetainedArtifacts: MAX_RETAINED_OMDA_GENERATED_ARTIFACTS_PER_USER,
  };
}

export function exportOmdaWorkerGeneratedArtifact(db: Db, userId: number, registryId: string, artifactId: string) {
  const worker = verifyOmdaWorker(db, userId, registryId);
  if (!worker.valid) {
    throw new TaskSessionError(409, 'worker_ledger_invalid', 'Worker registry history failed integrity verification');
  }
  const row = db.prepare(
    'SELECT id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, file_name, format, mime_type, content, content_sha256, content_bytes, created_at, completed_at ' +
    'FROM omda_worker_generated_artifacts WHERE id = ? AND user_id = ? AND registry_id = ?'
  ).get(artifactId, userId, registryId) as GeneratedArtifactRow | undefined;
  if (!row) throw new TaskSessionError(404, 'generated_artifact_not_found', 'Generated artifact not found');
  const result = readArtifact(row);
  return {
    artifact: { ...result.artifact, content: result.content },
    verification: result.verification,
  };
}
