# OMDA Agent Dispatch Lease

A dependency-free, single-process reference dispatcher for bounded task claiming.

## API

```js
import { createDispatchCoordinator } from "./index.mjs";
const queue = createDispatchCoordinator({ leaseMs: 60_000, maxAttempts: 3 });
queue.enqueue({ id:"task-1", agent:"writer", idempotencyKey:"request-0001", payload:{ prompt:"..." } });
const claim = queue.claim({ agent:"writer", workerId:"worker-1" });
if (claim) queue.complete({ taskId:claim.task.id, workerId:"worker-1", leaseToken:claim.leaseToken, result:{ ok:true } });
```

## Safety boundary

This implementation is intentionally in-memory and single-process. It demonstrates lease ownership, expiry, retry limits and idempotent enqueue semantics, but it is NOT durable and is NOT safe across multiple Render instances or process restarts. Before production use, replace the maps with a transactional persistent store and implement atomic compare-and-set claim/settle operations, durable unique idempotency constraints, authenticated worker identities, audit persistence, and receiver-side idempotency. Never infer exactly-once external side effects from this queue; leases provide at-least-once retry behavior.

Payloads and results are JSON-only and capped at 16 KiB. Lease duration is capped at 15 minutes and attempts at 20. No network calls or agent execution occur in this package.

## Test

`node --test tools/omda-agent-dispatch-lease/index.test.mjs`
