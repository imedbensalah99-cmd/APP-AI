# OMDA Workflow Plan Seal

A small, dependency-free integrity and freshness gate for plans produced by the OMDA DAG Workflow Planner.

## Use

```js
import { sealWorkflowPlan, verifyWorkflowPlanSeal } from "./index.mjs";

const seal = sealWorkflowPlan(readyPlan, { ttlMs: 300_000 });
const decision = verifyWorkflowPlanSeal(readyPlan, seal);
```

Only schema-version 1 plans with status `READY`, 1–100 scheduled tasks, and no unscheduled tasks can be sealed. The seal contains a SHA-256 digest of canonical JSON and an expiry window capped at one hour. Verification returns PASS only when the plan is unchanged and the seal is currently valid; malformed or stale evidence returns HOLD and a digest mismatch returns BLOCK.

## Security boundary

This is an integrity/freshness check, not an approval identity, signature, authorization token, durable one-time nonce, lease, or execution permission. Anyone able to replace both plan and seal can create a new pair. A real dispatcher must independently authenticate the approver, persist and atomically consume approval state, re-check live quotas and agent permissions, and enforce receiver-side idempotency. No task is executed here.
