#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { buildOpsSnapshot } from "./index.mjs";
const [inputPath,outputPath] = process.argv.slice(2);
if(!inputPath || process.argv.length>4){console.error("Usage: node cli.mjs <input.json> [output.json]");process.exit(2);}
try{
 const raw=await readFile(inputPath,"utf8");
 if(Buffer.byteLength(raw)>64*1024) throw new Error("input exceeds 64 KiB");
 const result=buildOpsSnapshot(JSON.parse(raw));
 const json=JSON.stringify(result,null,2)+"\n";
 if(outputPath) await writeFile(outputPath,json,{flag:"wx"}); else process.stdout.write(json);
}catch(error){console.error(error.message);process.exit(2);}
