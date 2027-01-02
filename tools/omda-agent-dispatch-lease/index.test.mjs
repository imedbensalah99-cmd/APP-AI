import test from "node:test";
import assert from "node:assert/strict";
import { createDispatchCoordinator } from "./index.mjs";

test("idempotent enqueue returns original task", () => {
  const q = createDispatchCoordinator();
  const a = q.enqueue({ id:"task-1", agent:"writer", idempotencyKey:"request-0001", payload:{x:1} });
  const b = q.enqueue({ id:"task-2", agent:"writer", idempotencyKey:"request-0001", payload:{x:1} });
  assert.equal(a.created, true); assert.equal(b.created, false); assert.equal(b.task.id, "task-1");
});
test("rejects idempotency key reuse with changed payload", () => {
  const q = createDispatchCoordinator();
  q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:{x:1}});
  assert.throws(()=>q.enqueue({id:"task-2",agent:"writer",idempotencyKey:"request-0001",payload:{x:2}}), /reused/);
});
test("claims only matching agent and hides lease token from task snapshot", () => {
  const q = createDispatchCoordinator();
  q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:{}});
  assert.equal(q.claim({agent:"reviewer",workerId:"worker-1"}), null);
  const c=q.claim({agent:"writer",workerId:"worker-1"});
  assert.ok(c.leaseToken); assert.equal(c.task.state,"running"); assert.equal("leaseToken" in c.task,false);
});
test("rejects a second claim while lease is active", () => {
  const q=createDispatchCoordinator(); q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:{}});
  q.claim({agent:"writer",workerId:"worker-1"});
  assert.equal(q.claim({agent:"writer",workerId:"worker-2"}),null);
});
test("only lease owner can complete", () => {
  const q=createDispatchCoordinator(); q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:{}});
  const c=q.claim({agent:"writer",workerId:"worker-1"});
  assert.throws(()=>q.complete({taskId:"task-1",workerId:"worker-2",leaseToken:c.leaseToken,result:{}}), /lease_not_owned/);
  assert.equal(q.complete({taskId:"task-1",workerId:"worker-1",leaseToken:c.leaseToken,result:{ok:true}}).state,"succeeded");
});
test("expired lease is requeued with a new token", () => {
  let time=1000; const q=createDispatchCoordinator({now:()=>time,leaseMs:1000});
  q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:{}});
  const a=q.claim({agent:"writer",workerId:"worker-1"}); time=2001;
  const b=q.claim({agent:"writer",workerId:"worker-2"});
  assert.ok(b); assert.notEqual(a.leaseToken,b.leaseToken); assert.equal(b.task.attempts,2);
});
test("old token cannot complete after lease expiry", () => {
  let time=1000; const q=createDispatchCoordinator({now:()=>time,leaseMs:1000});
  q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:{}});
  const a=q.claim({agent:"writer",workerId:"worker-1"}); time=2001;
  assert.throws(()=>q.complete({taskId:"task-1",workerId:"worker-1",leaseToken:a.leaseToken,result:{}}), /lease_not_owned/);
});
test("retryable failure requeues only within attempt budget", () => {
  const q=createDispatchCoordinator({maxAttempts:2});
  q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:{}});
  const a=q.claim({agent:"writer",workerId:"worker-1"});
  assert.equal(q.fail({taskId:"task-1",workerId:"worker-1",leaseToken:a.leaseToken,error:"temporary",retryable:true}).state,"queued");
  const b=q.claim({agent:"writer",workerId:"worker-2"});
  assert.equal(q.fail({taskId:"task-1",workerId:"worker-2",leaseToken:b.leaseToken,error:"again",retryable:true}).state,"failed");
});
test("payload size and shape are bounded", () => {
  const q=createDispatchCoordinator();
  assert.throws(()=>q.enqueue({id:"task-1",agent:"writer",idempotencyKey:"request-0001",payload:"x".repeat(17000)}), /16 KiB/);
  assert.throws(()=>q.enqueue({id:"bad id",agent:"writer",idempotencyKey:"request-0001",payload:{}}), /Invalid task id/);
});
test("invalid lease configuration is rejected", () => {
  assert.throws(()=>createDispatchCoordinator({leaseMs:1}), /leaseMs/);
  assert.throws(()=>createDispatchCoordinator({maxAttempts:99}), /maxAttempts/);
});
