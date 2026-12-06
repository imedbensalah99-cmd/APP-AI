import test from "node:test";
import assert from "node:assert/strict";
import { toJUnitXml } from "./junit.mjs";

test("renders healthy checks as passing JUnit test cases", () => {
  const xml = toJUnitXml({ checkedAt: "2026-12-06T04:00:00.000Z", checks: [
    { name: "liveness", status: "pass" }, { name: "readiness", status: "pass" }
  ]});
  assert.match(xml, /tests="2" failures="0"/);
  assert.equal((xml.match(/<testcase /g) || []).length, 2);
  assert.doesNotMatch(xml, /<failure/);
});

test("renders failed checks with bounded machine-readable reasons", () => {
  const xml = toJUnitXml({ checks: [
    { name: "liveness", status: "pass" },
    { name: "readiness", status: "fail", reason: "upstream_unavailable", httpStatus: 503 }
  ]});
  assert.match(xml, /tests="2" failures="1"/);
  assert.match(xml, /message="upstream_unavailable"/);
  assert.match(xml, /HTTP 503/);
});

test("escapes XML metacharacters in names and reasons", () => {
  const xml = toJUnitXml({ checks: [
    { name: "live<&", status: "fail", reason: "bad & <unsafe>" }
  ]});
  assert.match(xml, /live&lt;&amp;/);
  assert.match(xml, /bad &amp; &lt;unsafe&gt;/);
  assert.doesNotMatch(xml, /bad & <unsafe>/);
});

test("removes XML 1.0 forbidden control characters", () => {
  const xml = toJUnitXml({ checks: [
    { name: "live\u0001check", status: "fail", reason: "bad\u0002reason" }
  ]});
  assert.doesNotMatch(xml, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
});

test("rejects malformed probe results instead of producing misleading reports", () => {
  assert.throws(() => toJUnitXml({ checks: [] }), /invalid_probe_result/);
  assert.throws(() => toJUnitXml({ checks: [{ name: "live", status: "unknown" }] }), /invalid_probe_check/);
});
