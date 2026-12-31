# OMDA DAG Workflow Planner

Dependency-free deterministic planning-only engine for bounded task graphs. It calculates a feasible timeline from operator-supplied concurrency, CPU-unit, memory and wall-clock limits.

## Run
- node tools/omda-dag-workflow-planner/cli.mjs input.json
- node --test tools/omda-dag-workflow-planner/index.test.mjs

Input uses limits (maxParallel, cpuUnits, memoryMb, maxDurationMinutes) and tasks with id, durationMinutes, optional priority, optional dependsOn, and optional resources (cpuUnits, memoryMb).

READY means every task fits the supplied limits. BLOCK means at least one task cannot be scheduled or the makespan exceeds the time budget. Cycles and descendants of impossible tasks remain unscheduled with explicit reasons.

## Safety boundary
The planner never executes tasks, calls agents, contacts providers, claims leases or deploys services. It accepts bounded JSON, rejects unknown fields, caps graphs at 100 tasks and each duration at 24 hours, and emits an advisory plan. A future executor must re-check live capacity and use atomic claims and receiver-enforced idempotency before work starts.
