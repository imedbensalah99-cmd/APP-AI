#!/usr/bin/env node
import { readFile, writeFile, lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { planWorkflow } from "./index.mjs";
const [inputArg, outputArg] = process.argv.slice(2);
if (!inputArg || process.argv.length > 4) { process.stderr.write("Usage: node tools/omda-dag-workflow-planner/cli.mjs input.json [output.json]\\n"); process.exit(1); }
try {
 const inputPath=resolve(inputArg), stat=await lstat(inputPath);
 if (!stat.isFile() || stat.isSymbolicLink() || stat.size>65536) throw new Error("input must be a regular file no larger than 64 KiB");
 const result=planWorkflow(JSON.parse(await readFile(inputPath,"utf8"))), output=JSON.stringify(result,null,2)+"\\n";
 if (outputArg) { const p=resolve(outputArg); if (p===inputPath) throw new Error("input and output paths must differ");
   try { await lstat(p); throw new Error("refusing to overwrite existing output"); } catch(e) { if(e.code!=="ENOENT") throw e; }
   await writeFile(p,output,{flag:"wx",mode:0o600});
 } else process.stdout.write(output);
 process.exitCode=result.status==="READY"?0:2;
} catch(e) { process.stderr.write("Planner error: "+e.message+"\\n"); process.exitCode=1; }
