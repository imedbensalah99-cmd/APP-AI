# OMDA Audit Chain

A dependency-free Node.js append-only, bounded, tamper-evident event chain for local audit workflows.

## Use

```js
import { createAuditChain, verifyAuditChain } from './index.mjs';

const ledger = createAuditChain({ maxEvents: 500 });
ledger.append({
  eventId: 'evt-001',
  timestamp: new Date().toISOString(),
  actor: 'worker-a',
  action: 'task.lease.claimed',
  resourceType: 'task',
  resourceId: 'task-42',
  outcome: 'accepted',
  details: { attempt: 1, fence: 3 }
});
const records = ledger.export();
console.log(verifyAuditChain(records));
```

## Safety and integration contract

- The in-memory chain is bounded to 1,000 records; each event is limited to 16 KiB and 8 levels of JSON nesting.
- Event IDs must be unique within one chain. Actions/outcomes and identifiers are allowlisted.
- Details accept JSON-safe primitives, arrays, and plain objects only. Do not put passwords, tokens, private keys, raw prompts, or personal data in audit details.
- SHA-256 chaining detects accidental or unauthorized edits, deletion, insertion, and reordering when the trusted head hash is retained separately.
- A hash chain is **not a signature** and does not authenticate the writer. An attacker able to rewrite the entire ledger and trusted head can recompute it.
- This module is in-memory only. Production persistence must append and update the trusted head in one database transaction, enforce unique event IDs, and restrict write access. Exported JSON alone is not a durable audit store.
- No network, filesystem, database, or external service access is performed by this module.

## Test

```bash
node --test integrations/omda-audit-chain/index.test.mjs
```
