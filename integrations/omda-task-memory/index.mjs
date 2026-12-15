import {createHash} from 'node:crypto';
import {open, readFile, lstat, link, unlink, rename} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {validatePlan} from '../omda-freellmapi-workflow-studio/engine.mjs';

const MAX_BYTES=1024*1024, MAX_RECORDS=100, MAX_LINE=32*1024;
const sha=s=>createHash('sha256').update(s).digest('hex');
const canonical=v=>JSON.stringify(v);
const hashRecord=r=>sha(canonical({seq:r.seq,previousHash:r.previousHash,snapshot:r.snapshot}));
function snapshotPlan(plan, now=new Date().toISOString()){
  validatePlan(plan);
  if(typeof now!=='string'||!Number.isFinite(Date.parse(now))) throw new Error('Invalid timestamp');
  return {
    schemaVersion:1, createdAt:now,
    commandSha256:sha(plan.command),
    steps:plan.steps.map(s=>({
      id:s.id,kind:s.kind,title:s.title,status:s.status,
      dependsOn:[...s.dependsOn],approvalRequired:s.approvalRequired,approved:s.approved
    }))
  };
}
function parseJournal(text){
  if(typeof text!=='string'||Buffer.byteLength(text)>MAX_BYTES) throw new Error('Journal exceeds size limit');
  if(!text) return [];
  const lines=text.split('\n');
  if(lines.at(-1)==='') lines.pop();
  if(lines.length>MAX_RECORDS) throw new Error('Journal exceeds record limit');
  const records=[];
  let previousHash='0'.repeat(64);
  for(let i=0;i<lines.length;i++){
    if(Buffer.byteLength(lines[i])>MAX_LINE) throw new Error('Journal line exceeds size limit');
    let r; try{r=JSON.parse(lines[i]);}catch{throw new Error('Invalid journal JSON');}
    if(!r||Object.keys(r).sort().join(',')!=='hash,previousHash,seq,snapshot'||
       r.seq!==i+1||r.previousHash!==previousHash||
       typeof r.hash!=='string'||!/^[a-f0-9]{64}$/.test(r.hash)||
       !r.snapshot||r.snapshot.schemaVersion!==1||
       !Array.isArray(r.snapshot.steps)||r.snapshot.steps.length>24||
       typeof r.snapshot.commandSha256!=='string'||!/^[a-f0-9]{64}$/.test(r.snapshot.commandSha256))
      throw new Error('Invalid journal record or chain');
    for(const step of r.snapshot.steps){
      if(!step||typeof step.id!=='string'||typeof step.title!=='string'||
         !['todo','doing','done','blocked'].includes(step.status)||
         !Array.isArray(step.dependsOn)) throw new Error('Invalid task snapshot');
    }
    if(hashRecord(r)!==r.hash) throw new Error('Journal integrity check failed');
    previousHash=r.hash; records.push(r);
  }
  return records;
}
async function safeStat(path){
  try{const st=await lstat(path); if(st.isSymbolicLink()||!st.isFile())throw new Error('Journal path must be a regular file'); return st;}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
}
async function appendPlan(path,plan,{now}={}){
  const target=resolve(path);
  const lock=target+'.lock';
  let lockHandle;
  try{
    lockHandle=await open(lock,'wx',0o600);
    const st=await safeStat(target);
    if(st&&st.size>MAX_BYTES)throw new Error('Journal exceeds size limit');
    const existing=st?await readFile(target,'utf8'):'';
    const records=parseJournal(existing);
    if(records.length>=MAX_RECORDS)throw new Error('Journal record limit reached');
    const snapshot=snapshotPlan(plan,now);
    const prev=records.at(-1)?.hash??'0'.repeat(64);
    const record={seq:records.length+1,previousHash:prev,snapshot};
    record.hash=hashRecord(record);
    const next=existing+(existing&&!existing.endsWith('\n')?'\n':'')+canonical(record)+'\n';
    if(Buffer.byteLength(next)>MAX_BYTES)throw new Error('Journal exceeds size limit');
    const temp=target+'.'+process.pid+'.tmp';
    const handle=await open(temp,'wx',0o600);
    try{await handle.writeFile(next,'utf8');await handle.sync();}finally{await handle.close();}
    try{
      if(st) await rename(temp,target);
      else {await link(temp,target);await unlink(temp);}
    }catch(e){try{await unlink(temp);}catch{} throw e;}
    return {seq:record.seq,hash:record.hash,recordCount:record.seq};
  }finally{
    if(lockHandle)await lockHandle.close();
    if(lockHandle){try{await unlink(lock);}catch{}}
  }
}
async function readJournal(path){
  const target=resolve(path),st=await safeStat(target);
  if(!st)return [];
  if(st.size>MAX_BYTES)throw new Error('Journal exceeds size limit');
  return parseJournal(await readFile(target,'utf8'));
}
function verifyJournal(text){const records=parseJournal(text);return {valid:true,recordCount:records.length,lastHash:records.at(-1)?.hash??null};}
export {appendPlan,readJournal,verifyJournal,snapshotPlan,parseJournal,MAX_BYTES,MAX_RECORDS};
