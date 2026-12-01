import type { Db } from '../types.js';

export function up(db: Db): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS omda_worker_generated_artifacts (\n' +
    '  id TEXT PRIMARY KEY,\n' +
    '  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,\n' +
    '  approval_id TEXT NOT NULL UNIQUE REFERENCES omda_worker_approvals(id) ON DELETE RESTRICT,\n' +
    '  registry_id TEXT NOT NULL REFERENCES omda_workers(id) ON DELETE RESTRICT,\n' +
    '  assignment_id TEXT NOT NULL REFERENCES omda_worker_session_assignments(id) ON DELETE RESTRICT,\n' +
    '  session_id TEXT NOT NULL REFERENCES omda_task_sessions(id) ON DELETE RESTRICT,\n' +
    '  worker_id TEXT NOT NULL CHECK (length(worker_id) BETWEEN 8 AND 40),\n' +
    '  action TEXT NOT NULL CHECK (action = \'artifact.generate\'),\n' +
    '  status TEXT NOT NULL CHECK (status = \'succeeded\'),\n' +
    '  file_name TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 80 AND file_name NOT GLOB \'*[^A-Za-z0-9._-]*\' AND substr(file_name, 1, 1) GLOB \'[A-Za-z0-9]\' AND instr(file_name, \'..\') = 0),\n' +
    '  format TEXT NOT NULL CHECK (format IN (\'txt\', \'md\', \'json\')),\n' +
    '  mime_type TEXT NOT NULL CHECK (mime_type IN (\'text/plain; charset=utf-8\', \'text/markdown; charset=utf-8\', \'application/json; charset=utf-8\')),\n' +
    '  content TEXT NOT NULL CHECK (length(CAST(content AS BLOB)) BETWEEN 1 AND 65536),\n' +
    '  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64 AND content_sha256 NOT GLOB \'*[^0-9a-f]*\'),\n' +
    '  content_bytes INTEGER NOT NULL CHECK (content_bytes BETWEEN 1 AND 65536 AND content_bytes = length(CAST(content AS BLOB))),\n' +
    '  created_at TEXT NOT NULL,\n' +
    '  completed_at TEXT NOT NULL\n' +
    ');\n' +
    'CREATE INDEX IF NOT EXISTS idx_omda_worker_generated_artifacts_user ON omda_worker_generated_artifacts(user_id, registry_id, created_at DESC);\n' +
    'CREATE INDEX IF NOT EXISTS idx_omda_worker_generated_artifacts_session ON omda_worker_generated_artifacts(user_id, session_id, created_at DESC);\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_generated_artifacts_no_update BEFORE UPDATE ON omda_worker_generated_artifacts BEGIN SELECT RAISE(ABORT, \'OMDA generated artifacts are immutable\'); END;\n' +
    'CREATE TRIGGER IF NOT EXISTS trg_omda_worker_generated_artifacts_no_delete BEFORE DELETE ON omda_worker_generated_artifacts BEGIN SELECT RAISE(ABORT, \'OMDA generated artifacts are retained\'); END;'
  );
}

export function down(db: Db): void {
  const row = db.prepare('SELECT COUNT(*) AS count FROM omda_worker_generated_artifacts').get() as { count: number };
  if (row.count > 0) {
    throw new Error('Cannot roll back OMDA generated artifacts while files are retained');
  }
  db.exec(
    'DROP TRIGGER IF EXISTS trg_omda_worker_generated_artifacts_no_delete;\n' +
    'DROP TRIGGER IF EXISTS trg_omda_worker_generated_artifacts_no_update;\n' +
    'DROP INDEX IF EXISTS idx_omda_worker_generated_artifacts_session;\n' +
    'DROP INDEX IF EXISTS idx_omda_worker_generated_artifacts_user;\n' +
    'DROP TABLE IF EXISTS omda_worker_generated_artifacts;'
  );
}
