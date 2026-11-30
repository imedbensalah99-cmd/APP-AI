import type { Db } from '../types.js';

export function up(db: Db): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS omda_worker_approvals (\n' +
    '  id TEXT PRIMARY KEY,\n' +
    '  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,\n' +
    '  registry_id TEXT NOT NULL REFERENCES omda_workers(id) ON DELETE RESTRICT,\n' +
    '  assignment_id TEXT NOT NULL REFERENCES omda_worker_session_assignments(id) ON DELETE RESTRICT,\n' +
    '  worker_id TEXT NOT NULL CHECK (length(worker_id) BETWEEN 8 AND 40),\n' +
    '  session_id TEXT NOT NULL REFERENCES omda_task_sessions(id) ON DELETE RESTRICT,\n' +
    '  action TEXT NOT NULL CHECK (action IN (\'task.prepare\', \'artifact.generate\', \'website.preview\', \'job.draft\', \'email.draft\')),\n' +
    '  status TEXT NOT NULL CHECK (status IN (\'approved\', \'consumed\', \'revoked\', \'expired\')),\n' +
    '  revision INTEGER NOT NULL CHECK (revision IN (1, 2)),\n' +
    '  created_at TEXT NOT NULL,\n' +
    '  updated_at TEXT NOT NULL,\n' +
    '  expires_at TEXT NOT NULL,\n' +
    '  consumed_at TEXT,\n' +
    '  revoked_at TEXT,\n' +
    '  expired_at TEXT,\n' +
    '  CHECK ((status = \'approved\' AND revision = 1 AND consumed_at IS NULL AND revoked_at IS NULL AND expired_at IS NULL) OR (status = \'consumed\' AND revision = 2 AND consumed_at IS NOT NULL AND revoked_at IS NULL AND expired_at IS NULL) OR (status = \'revoked\' AND revision = 2 AND consumed_at IS NULL AND revoked_at IS NOT NULL AND expired_at IS NULL) OR (status = \'expired\' AND revision = 2 AND consumed_at IS NULL AND revoked_at IS NULL AND expired_at IS NOT NULL))\n' +
    ');\n' +
    'CREATE INDEX IF NOT EXISTS idx_omda_worker_approvals_user ON omda_worker_approvals(user_id, registry_id, created_at DESC);\n' +
    'CREATE INDEX IF NOT EXISTS idx_omda_worker_approvals_session ON omda_worker_approvals(user_id, session_id, status);\n' +
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_omda_worker_approvals_active_scope ON omda_worker_approvals(registry_id, session_id, action) WHERE status = \'approved\';\n' +
    'CREATE TABLE IF NOT EXISTS omda_worker_approval_events (\n' +
    '  approval_id TEXT NOT NULL REFERENCES omda_worker_approvals(id) ON DELETE RESTRICT,\n' +
    '  seq INTEGER NOT NULL CHECK (seq IN (0, 1)),\n' +
    '  action TEXT NOT NULL CHECK (action IN (\'approved\', \'consumed\', \'revoked\', \'expired\')),\n' +
    '  occurred_at TEXT NOT NULL,\n' +
    '  expires_at TEXT NOT NULL,\n' +
    '  previous_hash TEXT NOT NULL CHECK (length(previous_hash) = 64 AND previous_hash NOT GLOB \'*[^0-9a-f]*\'),\n' +
    '  event_hash TEXT NOT NULL CHECK (length(event_hash) = 64 AND event_hash NOT GLOB \'*[^0-9a-f]*\'),\n' +
    '  PRIMARY KEY (approval_id, seq)\n' +
    ');\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_approvals_identity_immutable BEFORE UPDATE OF id, user_id, registry_id, assignment_id, worker_id, session_id, action, created_at, expires_at ON omda_worker_approvals BEGIN SELECT RAISE(ABORT, \'OMDA worker approval identity is immutable\'); END;\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_approvals_no_delete BEFORE DELETE ON omda_worker_approvals BEGIN SELECT RAISE(ABORT, \'OMDA worker approvals are retained\'); END;\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_approval_events_no_update BEFORE UPDATE ON omda_worker_approval_events BEGIN SELECT RAISE(ABORT, \'OMDA worker approval events are append-only\'); END;\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_approval_events_no_delete BEFORE DELETE ON omda_worker_approval_events BEGIN SELECT RAISE(ABORT, \'OMDA worker approval events are append-only\'); END;'
  );
}
export function down(db: Db): void {
  const row = db.prepare('SELECT COUNT(*) AS count FROM omda_worker_approvals').get() as { count: number };
  if (row.count > 0) {
    throw new Error('Cannot roll back OMDA worker approvals while approval records or audit history are retained');
  }
  db.exec(
    'DROP TRIGGER IF EXISTS trg_omda_worker_approval_events_no_delete;\n' +
    'DROP TRIGGER IF EXISTS trg_omda_worker_approval_events_no_update;\n' +
    'DROP TRIGGER IF EXISTS trg_omda_worker_approvals_no_delete;\n' +
    'DROP TRIGGER IF EXISTS trg_omda_worker_approvals_identity_immutable;\n' +
    'DROP TABLE IF EXISTS omda_worker_approval_events;\n' +
    'DROP INDEX IF EXISTS idx_omda_worker_approvals_active_scope;\n' +
    'DROP INDEX IF EXISTS idx_omda_worker_approvals_session;\n' +
    'DROP INDEX IF EXISTS idx_omda_worker_approvals_user;\n' +
    'DROP TABLE IF EXISTS omda_worker_approvals;'
  );
}
