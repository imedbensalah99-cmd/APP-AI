# OMDA Worker Runtime SDK

Dependency-free Node.js client for the isolated OMDA worker runtime. Requires Node.js 20.18+ and HTTPS.

## Install / import

This repository-local package has no runtime dependencies:

```js
import { OmdaWorkerRuntimeClient } from './integrations/omda-worker-runtime-sdk/index.js';

const worker = new OmdaWorkerRuntimeClient({
  baseUrl: process.env.OMDA_WORKER_RUNTIME_URL,
  workerToken: process.env.OMDA_WORKER_TOKEN,
});
```

Set `OMDA_WORKER_RUNTIME_URL` to the worker runtime base path ending in `/api/omda/worker`. Keep the credential in the deployment's secret environment; never commit it, print it, or place it in browser storage.

## Supported operations

```js
const identity = await worker.getIdentity();
const lease = await worker.claimLease(taskSessionId, { ttlSeconds: 120 });
// Pass the current lease values returned by the runtime:
const result = await worker.consumeApproval(taskSessionId, {
  approvalId,
  action: 'task.prepare',
  leaseId: lease.leaseId,
  leaseToken: lease.leaseToken,
  leaseRevision: lease.revision,
});
// Release only when the worker is finished with its current lease:
await worker.releaseLease(taskSessionId, {
  leaseId: lease.leaseId,
  leaseToken: lease.leaseToken,
  expectedRevision: lease.revision,
});
```

The same `consumeApproval` method accepts the bounded `artifact.generate` and `website.preview` payloads documented by the server. The SDK deliberately does not expose `job.draft` or `email.draft` as executable actions: they remain authorization-only until dedicated handlers exist.

## Safety behavior

- HTTPS only; rejects URL credentials, query strings and fragments.
- Validates UUIDs, worker-token shape and lease fields before network access.
- 10-second default timeout, configurable from 500 to 30,000 ms.
- Request envelope capped at 280 KiB.
- Uses `redirect: 'error'` to avoid forwarding worker credentials across redirects.
- No automatic retries, especially for approval-consumption POSTs. A timeout can occur after the server commits; reconcile through owner-side artifact/preview history before requesting another approval.
- Never logs credentials or request bodies.
- No persistence, filesystem, shell, email, job submission, publishing or deployment behavior.

## Test

```sh
cd integrations/omda-worker-runtime-sdk
npm test
```

Tests use Node's built-in test runner and mocked fetch; no provider, network, paid API or media credit is used.
