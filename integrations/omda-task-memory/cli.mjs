#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {appendPlan,readJournal,verifyJournal} from './index.mjs';
const [command,input,output]=process.argv.slice(2);
try{
 if(command==='append'&&input&&output){
  const plan=JSON.parse(await readFile(input,'utf8'));
  const result=await appendPlan(output,plan);
  process.stdout.write(JSON.stringify({ok:true,...result})+'\n');
 }else if(command==='list'&&input){
  const records=await readJournal(input);
  process.stdout.write(JSON.stringify({ok:true,records:records.map(r=>({seq:r.seq,createdAt:r.snapshot.createdAt,stepCount:r.snapshot.steps.length,hash:r.hash}))},null,2)+'\n');
 }else if(command==='verify'&&input){
  const records=await readJournal(input);
  process.stdout.write(JSON.stringify({ok:true,...verifyJournal(records.map(r=>JSON.stringify(r)).join('\n'))})+'\n');
 }else{
  process.stderr.write('Usage: node cli.mjs append plan.json journal.jsonl | list journal.jsonl | verify journal.jsonl\n');
  process.exitCode=2;
 }
}catch(error){
 process.stderr.write((error?.message||'Task memory operation failed')+'\n');
 process.exitCode=1;
}
