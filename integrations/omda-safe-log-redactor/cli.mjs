#!/usr/bin/env node
import {readFile,writeFile} from 'node:fs/promises';
import {open} from 'node:fs/promises';
import {redactJSON} from './redact.mjs';
const [input,output]=process.argv.slice(2);
if(!input||!output||input===output){console.error('Usage: node cli.mjs <input.json> <new-output.json>');process.exit(2);}
try{
 const raw=await readFile(input,'utf8');
 const result=redactJSON(raw);
 const handle=await open(output,'wx',0o600);
 try{await handle.writeFile(result.json,'utf8');}finally{await handle.close();}
 console.log(JSON.stringify({written:true,redactionCount:result.total,categories:result.redactions,output:output}));
}catch(error){console.error(error.message);process.exit(2);}
