# OMDA Task Memory Journal

A local, operator-controlled JSONL journal for retaining immutable workflow-plan snapshots.

## Commands

```bash
node integrations/omda-task-memory/cli.mjs append plan.json ./tasks.jsonl
node integrations/omda-task-memory/cli.mjs list ./tasks.jsonl
node integrations/omda-task-memory/cli.mjs verify ./tasks.jsonl
```

The input plan must use the Workflow Studio schema. Each record stores a SHA-256 digest of the command rather than the raw command, plus bounded step metadata and a chained integrity hash. The journal is local to the explicitly selected path; no network, provider, database, cloud storage, or automatic execution is involved.

Limits: 1 MiB total, 100 records, 32 KiB per line. Files and lock/temp files are created with owner-only permissions where supported. A concurrent writer is rejected while the lock exists; stale locks require operator inspection and removal.

The hash chain detects accidental or unsophisticated modification, but is not a digital signature and does not prove author identity. Back up the journal yourself. Do not store secrets in task titles or notes.
