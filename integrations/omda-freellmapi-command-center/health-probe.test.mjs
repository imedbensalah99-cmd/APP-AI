import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRuntimeOrigin, probeRuntime } from './health-probe.mjs';

test('accepts an HTTPS origin and strips a trailing slash', () => {
  assert.equal(normalizeRuntimeOrigin('https://runtime.example/'), 'https://runtime.example');
});
test('rejects HTTP, credentials, paths, query and fragments', () => {
  for (const value of ['http://runtime.example','https://u:p@runtime.example','https://runtime.example/api','https://runtime.example/?x=1','https://runtime.example/#x']) {
    assert.throws(() => normalizeRuntimeOrigin(value), TypeError);
  }
});
test('rejects overlong and non-string URLs', () => {
  assert.throws(() => normalizeRuntimeOrigin('x'.repeat(2049)));
  assert.throws(() => normalizeRuntimeOrigin(null));
});
test('sends only bounded unauthenticated GET probes and sanitizes output', async () => {
  const calls=[];
  const fetchImpl=async (url,init) => {
    calls.push({url,init});
    return {status:200,headers:{get:()=> '80'},text:async()=>JSON.stringify(url.endsWith('/livez')
      ? {status:'ok',version:'1.2',uptime_s:10,secret:'never expose'}
      : {status:'ok',ready_upstreams:2,api_key:'never expose'})};
  };
  const result=await probeRuntime('https://runtime.example',{fetchImpl});
  assert.equal(result.overall,'healthy');
  assert.equal(result.live.uptimeSeconds,10);
  assert.equal(result.ready.readyUpstreams,2);
  assert.equal(JSON.stringify(result).includes('never expose'),false);
  assert.equal(calls.length,2);
  for(const call of calls){
    assert.equal(call.init.method,'GET');
    assert.equal(call.init.credentials,'omit');
    assert.equal(call.init.redirect,'error');
    assert.equal(call.init.cache,'no-store');
    assert.equal(call.init.headers.Accept,'application/json');
  }
});
test('reports an unavailable readiness endpoint without leaking response text', async () => {
  const fetchImpl=async url=>({status:url.endsWith('/livez')?200:503,headers:{get:()=>null},text:async()=>url.endsWith('/livez')?'{"status":"ok"}':'{"status":"unavailable","reason":"no_upstreams_configured","token":"x"}'});
  const result=await probeRuntime('https://runtime.example',{fetchImpl});
  assert.equal(result.overall,'degraded');
  assert.equal(result.ready.state,'http_error');
  assert.equal(JSON.stringify(result).includes('"token"'),false);
});
test('rejects oversized and malformed JSON responses', async () => {
  const tooLarge=async()=>({status:200,headers:{get:()=> '9000'},text:async()=>''});
  assert.equal((await probeRuntime('https://runtime.example',{fetchImpl:tooLarge})).live.state,'response_too_large');
  const malformed=async()=>({status:200,headers:{get:()=>null},text:async()=>'{bad'});
  assert.equal((await probeRuntime('https://runtime.example',{fetchImpl:malformed})).live.state,'invalid_response');
});
test('maps fetch failures to sanitized network errors', async () => {
  const result=await probeRuntime('https://runtime.example',{fetchImpl:async()=>{throw new Error('secret URL token');}});
  assert.equal(result.live.state,'network_error');
  assert.equal(JSON.stringify(result).includes('secret URL'),false);
});
test('rejects unsafe timeout configuration', async () => {
  await assert.rejects(()=>probeRuntime('https://runtime.example',{fetchImpl:async()=>{},timeoutMs:50}),TypeError);
});

test('stops reading a streamed response as soon as it exceeds the byte cap', async () => {
  let cancelled=false;
  const chunks=[new Uint8Array(3000),new Uint8Array(2000)];
  const fetchImpl=async()=>({status:200,headers:{get:()=>null},body:{
    getReader(){return {async read(){return chunks.length?{done:false,value:chunks.shift()}:{done:true};},async cancel(){cancelled=true;},releaseLock(){}};}
  }});
  const result=await probeRuntime('https://runtime.example',{fetchImpl});
  assert.equal(result.live.state,'response_too_large');
  assert.equal(cancelled,true);
});
