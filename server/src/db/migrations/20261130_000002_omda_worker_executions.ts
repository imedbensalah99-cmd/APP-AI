import type { Db } from '../types.js';

export function up(db: Db): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS omda_worker_executions (\n' +
    '  id TEXT PRIMARY KEY,\n' +
    '  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,\n' +
    '  approval_id TEXT NOT NULL UNIQUE REFERENCES omda_worker_approvals(id) ON DELETE RESTRICT,\n' +
    '  registry_id TEXT NOT NULL REFERENCES omda_workers(id) ON DELETE RESTRICT,\n' +
    '  assignment_id TEXT NOT NULL REFERENCES omda_worker_session_assignments(id) ON DELETE RESTRICT,\n' +
    '  session_id TEXT NOT NULL REFERENCES omda_task_sessions(id) ON DELETE RESTRICT,\n' +
    '  worker_id TEXT NOT NULL CHECK (length(worker_id) BETWEEN 8 AND 40),\n' +
    '  action TEXT NOT NULL CHECK (action = \\'task.prepare\\'),\n' +
    '  status TEXT NOT NULL CHECK (status = \\'succeeded\\'),\n' +
    '  artifact_json TEXT NOT NULL CHECK (length(CAST(artifact_json AS BLOB)) BETWEEN 2 AND 8192),\n' +
    '  artifact_sha256 TEXT NOT NULL CHECK (length(artifact_sha256) = 64 AND artifact_sha256 NOT GLOB \\'*[^0-9a-f]*\\'),\n' +
    '  artifact_bytes INTEGER NOT NULL CHECK (artifact_bytes BETWEEN 2 AND 8192),\n' +
    '  created_at TEXT NOT NULL,\n' +
    '  completed_at TEXT NOT NULL\n' +
    ');\n' +
    'CREATE INDEX IF NOT EXISTS idx_omda_worker_executions_user ON omda_worker_executions(user_id, registry_id, created_at DESC);\n' +
    'CREATE INDEX IF NOT EXISTS idx_omda_worker_executions_session ON omda_worker_executions(user_id, session_id, created_at DESC);\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_executions_no_update BEFORE UPDATE ON omda_worker_executions BEGIN SELECT RAISE(ABORT, \\'OMDA worker execution artifacts are immutable\\'); END;\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_executions_no_delete BEFORE DELETE ON omda_worker_executions BEGIN SELECT RAISE(ABORT, \\'OMDA worker execution artifacts are retained\\'); END;'
  );
}

export function down(db: Db): void {
  const row = db.prepare('SELECT COUNT(*) AS count FROM omda_worker_executions').get() as { count: number };
  if (row.count > 0) {
    throw new Error('Cannot roll back OMDA worker executions while execution artifacts are retained');
  }
  db.exec(
    'DROP TRIGGER IF EXISTS trg_omda_worker_executions_no_delete;\n' +
    'DROP TRIGGER IF EXISTS trg_omda_worker_executions_no_update;\n' +
    'DROP INDEX IF EXISTS idx_omda_worker_executions_session;\n' +
    'DROP INDEX IF EXISTS idx_omda_worker_executions_user;\n' +
    'DROP TABLE IF EXISTS omda_worker_executions;'
  );
}
