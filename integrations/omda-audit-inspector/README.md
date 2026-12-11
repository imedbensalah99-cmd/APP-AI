# OMDA Audit Inspector

Read-only verifier for JSON exports produced by `createAuditLedger().exportJson()`.

## Run

```bash
node integrations/omda-audit-inspector/cli.mjs ./audit-export.json
```

Exit codes: **0** valid chain, **1** well-formed export with failed integrity verification, **2** invalid input or I/O error.

The inspector validates the existing SHA-256 hash chain, reports event counts and first/last timestamps, and deliberately does not print task IDs, event details, or other event content. It does not repair, rewrite, upload, or persist the source file.

Limits: 256 KiB input, 500 events, schema version 1. This proves internal consistency against accidental or partial modification; it does not prove who created the file or protect against an attacker who can rewrite the entire chain and recompute hashes. Use signed exports for authenticity.
