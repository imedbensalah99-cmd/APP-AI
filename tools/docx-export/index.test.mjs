import test from "node:test";
import assert from "node:assert/strict";
import { buildDocx } from "./index.mjs";
const input={title:"Application Review",subtitle:"Human reviewed",paragraphs:["Candidate facts only.","Arabic: مرحباً"],bullets:["Verify dates","Confirm source CV"]};
test("creates an Office Open XML ZIP package",()=>{const b=buildDocx(input);assert.equal(b.readUInt32LE(0),0x04034b50);assert.equal(b.readUInt32LE(b.length-22),0x06054b50);});
test("escapes XML and retains UTF-8",()=>{const s=buildDocx({title:"A & B",paragraphs:["<script> مرحباً"]}).toString("utf8");assert.match(s,/A &amp; B/);assert.match(s,/&lt;script&gt;/);assert.doesNotMatch(s,/<script>/);});
test("rejects unknown fields and malformed arrays",()=>{assert.throws(()=>buildDocx({...input,macros:true}),/Unknown/);assert.throws(()=>buildDocx({title:"x",paragraphs:"bad"}),/limit/);});
test("enforces count and text limits",()=>{assert.throws(()=>buildDocx({title:"x".repeat(121)}),/title/);assert.throws(()=>buildDocx({title:"x",bullets:Array(31).fill("x")}),/limit/);assert.throws(()=>buildDocx({title:"x",paragraphs:["bad\u0000text"]}),/invalid/);});
test("is deterministic for identical input",()=>{assert.deepEqual(buildDocx(input),buildDocx(input));});