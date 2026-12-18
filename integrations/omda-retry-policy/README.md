# OMDA Retry Policy

A dependency-free, deterministic retry decision helper. It plans retries; it does not execute requests, schedule timers, or replay jobs.

## Use

```js
import { planRetry } from "./index.mjs";

const decision = planRetry({
  method: "GET",
  status: 503,
  attempt: 1,
  maxAttempts: 3,
  baseDelayMs: 500,
  random: 0.5
});
```

For POST, provide a stable idempotency key only when the receiving endpoint actually enforces idempotency. A key string alone cannot guarantee server-side deduplication.

Retryable statuses: 408, 425, 429, 500, 502, 503, 504. Authentication, authorization, not-found, and validation responses are not retried. Delays use capped exponential backoff with bounded jitter and optional Retry-After milliseconds.

Limits: at most five attempts; computed delay capped at 30 seconds. The caller remains responsible for cancellation, deadlines, lease ownership, persistence, and confirming that replay is safe.
