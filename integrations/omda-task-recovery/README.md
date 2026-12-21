# OMDA Task Recovery Planner
Dependency-free deterministic planner for tasks whose worker lease may have expired.

```js
import { planTaskRecovery } from './index.mjs';
const decision = planTaskRecovery({
 taskId:'task-42', status:'running', attempt:1, maxAttempts:4,
 leaseExpiresAt:'2026-12-20T04:59:00Z', executionSafety:'read_only'
}, { now:Date.now(), retryDelayMs:5000 });
console.log(decision);
```

Decisions: `wait`, `schedule_retry`, `needs_review`, `mark_failed`, `no_recovery`.
Non-idempotent operations are never replayed automatically. Idempotent operations require a stable key, which must also be enforced by the receiver.

This is a planner only: it does not claim leases, mutate a database, enqueue jobs, call providers, or execute work. A production adapter must atomically compare-and-swap lease/version state and persist the decision before scheduling. Hash-based recovery IDs are deterministic identifiers, not authorization tokens.

Bounds: 1–10 attempts, retry delay 0–1 hour, task ID up to 128 characters. Unknown task fields are rejected.
