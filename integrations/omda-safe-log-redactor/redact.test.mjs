import test from 'node:test';
import assert from 'node:assert/strict';
import {redactJSON,MAX_INPUT} from './redact.mjs';
test('redacts bearer credentials and common secret fields',()=>{
 const r=redactJSON(JSON.stringify({authorization:'Bearer abcdefghijklmnop',api_key:'sk-example-secret-value',nested:{password:'p@ssword123'}}));
 assert.doesNotMatch(r.json,/abcdefghijklmnop|sk-example-secret-value|p@ssword123/);
 assert.equal(r.total,3);
});
test('redacts GitHub tokens, private keys and sensitive URL query values',()=>{
 const input={token:'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',pem:'-----BEGIN PRIVATE KEY-----\nSECRET-MATERIAL\n-----END PRIVATE KEY-----',url:'https://x.invalid/?access_token=abc123&ok=1'};
 const r=redactJSON(JSON.stringify(input));
 assert.doesNotMatch(r.json,/ABCDEFGHIJKLMNOPQRSTUVWXYZ|SECRET-MATERIAL|access_token=abc123/);
 assert.match(r.json,/ok=1/);
 assert.equal(r.total,3);
});
test('preserves safe structure and primitive values',()=>{
 const r=redactJSON('{"status":"ready","count":2,"ok":true,"items":["one",null]}');
 assert.deepEqual(JSON.parse(r.json),{status:'ready',count:2,ok:true,items:['one',null]});
 assert.equal(r.total,0);
});
test('redacts nested sensitive field names regardless of value type',()=>{
 const r=redactJSON('{"nested":{"client_secret":{"unexpected":true},"safe":"yes"}}');
 assert.deepEqual(JSON.parse(r.json),{nested:{client_secret:'[REDACTED]',safe:'yes'}});
});
test('rejects invalid JSON and oversized input',()=>{
 assert.throws(()=>redactJSON('{bad'),/Invalid JSON/);
 assert.throws(()=>redactJSON(' '.repeat(MAX_INPUT+1)),/64 KiB/);
});
test('bounds nesting, arrays and object properties',()=>{
 let deep='{}';for(let i=0;i<10;i++)deep='{"x":'+deep+'}';
 assert.throws(()=>redactJSON(deep),/depth/);
 assert.throws(()=>redactJSON(JSON.stringify(Array(101).fill('x'))),/Array item/);
 assert.throws(()=>redactJSON(JSON.stringify(Object.fromEntries(Array.from({length:101},(_,i)=>['k'+i,i])))),/property limit/);
});
