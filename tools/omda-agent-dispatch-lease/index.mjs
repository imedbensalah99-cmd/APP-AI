import { randomUUID } from "node:crypto";

const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/;
const KEY = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{7,127}$/;
const STATES = new Set(["queued", "running", "succeeded", "failed", "cancelled"]);

function assertId(value, field) {
  if (typeof value !== "string" || !ID.test(value)) throw new TypeError(`Invalid ${field}`);
}
function assertNow(now) {
  if (!Number.isSafeInteger(now) || now < 0) throw new TypeError("now must be a non-negative safe integer");
}
function copy(value) { return structuredClone(value); }

/** Single-process reference coordinator. Replace its maps with a durable atomic store before multi-instance use. */
export function createDispatchCoordinator({ leaseMs = 60_000, maxAttempts = 3, now = () => Date.now() } = {}) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 15 * 60_000) throw new RangeError("leaseMs must be 1s..15m");
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) throw new RangeError("maxAttempts must be 1..20");
  const tasks = new Map();
  const idempotency = new Map();

  function snapshot(task) {
    const { leaseToken, ...safe } = task;
    return copy(safe);
  }

  function enqueue({ id, agent, idempotencyKey, payload }) {
    assertId(id, "task id"); assertId(agent, "agent");
    if (typeof idempotencyKey !== "string" || !KEY.test(idempotencyKey)) throw new TypeError("Invalid idempotencyKey");
    if (payload === undefined) throw new TypeError("payload is required");
    const encoded = JSON.stringify(payload);
    if (encoded === undefined || Buffer.byteLength(encoded) > 16_384) throw new RangeError("payload must be JSON and <=16 KiB");
    if (tasks.has(id)) throw new Error("task id already exists");
    const existing = idempotency.get(idempotencyKey);
    if (existing) {
      if (existing.agent !== agent || existing.payload !== encoded) throw new Error("idempotency key reused with different request");
      return { created: false, task: snapshot(tasks.get(existing.taskId)) };
    }
    const task = { id, agent, payload: JSON.parse(encoded), state: "queued", attempts: 0, createdAt: now(), updatedAt: now(), leaseUntil: null, leaseToken: null, result: null, error: null };
    tasks.set(id, task);
    idempotency.set(idempotencyKey, { taskId: id, agent, payload: encoded });
    return { created: true, task: snapshot(task) };
  }

  function claim({ agent, workerId }) {
    assertId(agent, "agent"); assertId(workerId, "workerId");
    const time = now(); assertNow(time);
    for (const task of tasks.values()) {
      if (task.state === "running" && task.leaseUntil <= time) {
        task.state = task.attempts >= maxAttempts ? "failed" : "queued";
        task.leaseUntil = null; task.leaseToken = null; task.error = task.state === "failed" ? "lease_expired_max_attempts" : "lease_expired";
        task.updatedAt = time;
      }
    }
    const task = [...tasks.values()].filter(t => t.state === "queued" && t.agent === agent && t.attempts < maxAttempts).sort((a,b) => a.createdAt-b.createdAt || a.id.localeCompare(b.id))[0];
    if (!task) return null;
    task.state = "running"; task.attempts += 1; task.workerId = workerId;
    task.leaseToken = randomUUID(); task.leaseUntil = time + leaseMs; task.updatedAt = time;
    return { task: snapshot(task), leaseToken: task.leaseToken };
  }

  function complete({ taskId, workerId, leaseToken, result }) {
    return settle({ taskId, workerId, leaseToken, result, state: "succeeded" });
  }
  function fail({ taskId, workerId, leaseToken, error, retryable = false }) {
    if (typeof error !== "string" || error.length < 1 || error.length > 500) throw new TypeError("error must be 1..500 characters");
    const task = ownedLease(taskId, workerId, leaseToken);
    task.state = retryable && task.attempts < maxAttempts ? "queued" : "failed";
    task.error = error; task.leaseToken = null; task.leaseUntil = null; task.updatedAt = now();
    return snapshot(task);
  }
  function settle({ taskId, workerId, leaseToken, result, state }) {
    const task = ownedLease(taskId, workerId, leaseToken);
    const encoded = JSON.stringify(result ?? null);
    if (Buffer.byteLength(encoded) > 16_384) throw new RangeError("result must be <=16 KiB");
    task.state = state; task.result = JSON.parse(encoded); task.error = null;
    task.leaseToken = null; task.leaseUntil = null; task.updatedAt = now();
    return snapshot(task);
  }
  function ownedLease(taskId, workerId, leaseToken) {
    assertId(taskId, "taskId"); assertId(workerId, "workerId");
    const task = tasks.get(taskId);
    if (!task || task.state !== "running" || task.workerId !== workerId || typeof leaseToken !== "string" || task.leaseToken !== leaseToken || task.leaseUntil <= now()) throw new Error("lease_not_owned_or_expired");
    return task;
  }
  function get(taskId) { assertId(taskId, "taskId"); const task = tasks.get(taskId); return task ? snapshot(task) : null; }
  return Object.freeze({ enqueue, claim, complete, fail, get });
}
