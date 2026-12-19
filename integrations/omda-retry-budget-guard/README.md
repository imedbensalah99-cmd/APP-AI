# OMDA Retry Budget Guard

A dependency-free, side-effect-free retry decision helper for Node.js 20+. It returns a decision; it does not sleep, issue requests, persist state, or execute tasks.

## Usage

```js
import { decideRetry } from "./index.mjs";

const decision = decideRetry({
  method: "GET",
  status: 503,
  attempt: 1,
  now: Date.now(),
  deadlineAt: Date.now() + 45_000
});
console.log(decision);
```

Mutating methods require an idempotency key matching 8–128 safe characters. Retryable HTTP statuses are 408, 425, 429, 500, 502, 503 and 504. A small allowlist of transient network error codes is supported. Attempts, delay and deadline are bounded.

Run tests:

```bash
node --test integrations/omda-retry-budget-guard/index.test.mjs
```

This helper is not yet wired into the server task executor. Integrators must persist attempt counters and enforce single-flight/lease ownership before using its decision to issue another request.
