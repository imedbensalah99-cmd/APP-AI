# Audit Evidence Report

createAuditEvidenceReport(records, checkpoint) combines the existing audit-chain and checkpoint verifiers into a metadata-only evidence result.

## Why this exists

The checkpoint helper reports whether a chain has advanced, but its summary-only interface cannot compare the retained checkpoint hash with the historical record at the checkpoint event count. This adapter performs that additional anchor comparison before declaring an advanced chain valid.

## Usage

    import { createAuditEvidenceReport } from './evidence-report.mjs';
    const report = createAuditEvidenceReport(auditRecords, separatelyStoredCheckpoint);
    if (report.status !== 'valid') throw new Error('Audit evidence verification failed');

The report excludes event payloads, actors, resource identifiers, and details. Its integrityDigest is a deterministic SHA-256 digest of report metadata; it is not a signature or trusted timestamp.

## Trust boundary

- Keep the checkpoint independently from the audit export.
- Protect the checkpoint with a separate access boundary or signing system.
- This utility does not persist evidence, contact a timestamp authority, sign data, or write to the runtime database.
- An unsigned report is not proof against an attacker who controls both the chain and checkpoint.
- The adapter relies on the existing chain verifier bounds (maximum 1,000 records and event schema/size limits).

## Test

    node --test integrations/omda-audit-chain/evidence-report.test.mjs
