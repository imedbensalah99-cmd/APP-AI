const MAX_INPUT=65536, MAX_DEPTH=8, MAX_ITEMS=100, MAX_STRING=8192;
const SECRET_KEY=/^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret|authorization|private[_-]?key)$/i;
const patterns=[
  {name:'authorization',re:/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi,replace:'$1 [REDACTED]'},
  {name:'key_assignment',re:/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret|authorization)\s*([=:])\s*["']?[^\s"',;}]+/gi,replace:'$1$2[REDACTED]'},
  {name:'github_token',re:/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,replace:'[REDACTED_GITHUB_TOKEN]'},
  {name:'private_key',re:/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,replace:'[REDACTED_PRIVATE_KEY]'},
  {name:'sensitive_query',re:/([?&](?:token|key|secret|password|authorization|access_token)=)[^&#\s]*/gi,replace:'$1[REDACTED]'}
];
function redactText(input,counters){
  let out=input.slice(0,MAX_STRING);
  for(const p of patterns){
    const matches=[...out.matchAll(p.re)];
    if(matches.length){counters[p.name]=(counters[p.name]||0)+matches.length;out=out.replace(p.re,p.replace);}
  }
  return out;
}
function walk(value,counters,depth=0){
  if(depth>MAX_DEPTH)throw new Error('Maximum JSON depth exceeded');
  if(typeof value==='string')return redactText(value,counters);
  if(Array.isArray(value)){
    if(value.length>MAX_ITEMS)throw new Error('Array item limit exceeded');
    return value.map(v=>walk(v,counters,depth+1));
  }
  if(value&&typeof value==='object'){
    const entries=Object.entries(value);
    if(entries.length>MAX_ITEMS)throw new Error('Object property limit exceeded');
    const out={};
    for(const [key,v] of entries){
      if(SECRET_KEY.test(key)){counters.sensitive_field=(counters.sensitive_field||0)+1;out[key]='[REDACTED]';continue;}
      const safeKey=redactText(key,counters);
      if(Object.hasOwn(out,safeKey))throw new Error('Redaction caused duplicate object keys');
      out[safeKey]=walk(v,counters,depth+1);
    }
    return out;
  }
  if(value===null||typeof value==='boolean'||typeof value==='number')return value;
  throw new Error('Unsupported JSON value');
}
function redactJSON(text){
  if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX_INPUT)throw new Error('Input must be JSON text no larger than 64 KiB');
  let parsed;try{parsed=JSON.parse(text);}catch{throw new Error('Invalid JSON input');}
  const counts={};const output=walk(parsed,counts);
  return {json:JSON.stringify(output,null,2)+'\n',redactions:counts,total:Object.values(counts).reduce((a,b)=>a+b,0)};
}
export {redactJSON,MAX_INPUT};
