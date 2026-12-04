# Worker startup preflight

Use the non-mutating probe before starting a worker loop:

```js
import { OmdaWorkerRuntimeClient } from './index.js';
import { runWorkerPreflight } from './preflight.js';

const client = new OmdaWorkerRuntimeClient({
  baseUrl: process.env.OMDA_WORKER_RUNTIME_URL,
  workerToken: process.env.OMDA_WORKER_TOKEN,
});
const readiness = await runWorkerPreflight(client);
if (!readiness.ok) {
  // Log only this sanitized result; do not print environment variables or request headers.
  process.exitCode = 1;
} else {
  // Safe to continue to the worker's normal, separately authorized polling loop.
}
console.log(JSON.stringify(readiness));
```

This probe performs only authenticated identity GET. It does not claim or renew leases, consume approvals, create artifacts, or start tasks. The result deliberately omits worker IDs, token material, URLs, raw error messages and response bodies.
