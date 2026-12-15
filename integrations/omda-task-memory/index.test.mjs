import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makePlan,updateStep} from '../omda-freellmapi-workflow-studio/engine.mjs';
import {appendPlan,readJournal,verifyJournal,MAX_RECORDS} from './index.mjs';

async function fixture(fn){const dir=await mkdtemp(join(tmpdir(),'omda-memory-'));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
test('appends task snapshots without storing raw command text',async()=>fixture(async dir=>{
 const file=join(dir,'tasks.jsonl'),plan=makePlan('private project command text');
 const result=await appendPlan(file,plan,{now:'2026-12-15T05:00:00.000Z'});
 const records=await readJournal(file);
 assert.equal(result.seq,1);assert.equal(records.length,1);
 assert.equal(records[0].snapshot.commandSha256.length,64);
 assert.equal(JSON.stringify(records).includes('private project command text'),false);
}));
test('maintains a verifiable hash chain across progress snapshots',async()=>fixture(async dir=>{
 const file=join(dir,'tasks.jsonl');let p=makePlan('build website');
 await appendPlan(file,p,{now:'2026-12-15T05:00:00.000Z'});
 p=updateStep(p,'website-1','done');
 await appendPlan(file,p,{now:'2026-12-15T05:01:00.000Z'});
 const records=await readJournal(file);
 assert.equal(records[1].previousHash,records[0].hash);
 assert.equal(verifyJournal(records.map(JSON.stringify).join('\n')).valid,true);
}));
test('detects content and ordering tampering',async()=>fixture(async dir=>{
 const file=join(dir,'tasks.jsonl');await appendPlan(file,makePlan('job plan'));
 let raw=await readFile(file,'utf8');raw=raw.replace('"status":"todo"','"status":"done"');
 await writeFile(file,raw);
 await assert.rejects(()=>readJournal(file),/integrity/);
}));
test('rejects malformed input and corrupted chain',async()=>{
 assert.throws(()=>verifyJournal('{bad json}'),/Invalid/);
 assert.throws(()=>verifyJournal(JSON.stringify({seq:2})),/Invalid/);
});
test('refuses symlinks and never overwrites unrelated files',async()=>fixture(async dir=>{
 const file=join(dir,'existing.jsonl');await writeFile(file,'keep');
 await assert.rejects(()=>appendPlan(file,makePlan('task')),/Invalid journal/);
 assert.equal(await readFile(file,'utf8'),'keep');
 const linkPath=join(dir,'linked.jsonl');await symlink(file,linkPath);
 await assert.rejects(()=>appendPlan(linkPath,makePlan('task')),/regular file/);
 assert.equal(await readFile(file,'utf8'),'keep');
}));
test('enforces the record limit',async()=>fixture(async dir=>{
 const file=join(dir,'tasks.jsonl');let p=makePlan('task');
 for(let i=0;i<MAX_RECORDS;i++)await appendPlan(file,p,{now:'2026-12-15T05:00:00.000Z'});
 await assert.rejects(()=>appendPlan(file,p),/record limit/);
}));
