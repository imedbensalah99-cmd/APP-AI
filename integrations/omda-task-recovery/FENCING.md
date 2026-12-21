# Lease fencing integration contract

The pure predicate in `fencing.mjs` is a final-write guard, not a lease store.

## Required storage contract

1. Store a monotonically increasing integer `fence` on each task.
2. Increment it atomically whenever a lease is granted or reclaimed.
3. Give the worker the fence value and an unpredictable owner identifier.
4. Before committing a task result, read the current fence and owner and perform the result write in the **same database transaction**.
5. Accept the write only when both values still match the worker's lease. A stale worker must discard its result.

Illustrative SQLite pattern (adapt column/table names to the actual schema):

```sql
BEGIN IMMEDIATE;
UPDATE tasks
SET result_json = ?, status = 'succeeded'
WHERE id = ? AND lease_fence = ? AND lease_owner = ? AND status = 'running';
-- The caller MUST check changes() = 1 before committing.
COMMIT;
```

If zero rows changed, the worker no longer owns the lease and must not publish its result. Do not split the ownership check and write across transactions.

## Important limits

- Fence values must never be reset or reused for a task identifier.
- The receiver of an external side effect must enforce its own idempotency key; a local fence cannot undo a request already accepted by a provider.
- This repository addition does not change the server schema, claim leases, or connect to the production worker. The predicate is a reusable guard until a reviewed transactional adapter is implemented and concurrency-tested.
