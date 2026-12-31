const TASK_KEYS = new Set(["id", "dependsOn", "durationMinutes", "priority", "resources"]);
const RESOURCE_KEYS = new Set(["cpuUnits", "memoryMb"]);
const LIMIT_KEYS = new Set(["maxParallel", "cpuUnits", "memoryMb", "maxDurationMinutes"]);
const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
function object(v, label) { if (!v || typeof v !== "object" || Array.isArray(v)) throw new TypeError(label + " must be an object"); return v; }
function keysOnly(v, allowed, label) { for (const k of Object.keys(v)) if (!allowed.has(k)) throw new TypeError("unknown " + label + " field: " + k); }
function integer(v, label, min, max) { if (!Number.isSafeInteger(v) || v < min || v > max) throw new RangeError(label + " must be an integer between " + min + " and " + max); return v; }
export function planWorkflow(input) {
  object(input, "input"); keysOnly(input, new Set(["tasks", "limits"]), "input");
  if (!Array.isArray(input.tasks) || input.tasks.length < 1 || input.tasks.length > 100) throw new RangeError("tasks must contain 1..100 items");
  const l = object(input.limits, "limits"); keysOnly(l, LIMIT_KEYS, "limits");
  const maxParallel = integer(l.maxParallel, "maxParallel", 1, 8), cpuUnits = integer(l.cpuUnits, "cpuUnits", 1, 64);
  const memoryMb = integer(l.memoryMb, "memoryMb", 64, 65536), maxDurationMinutes = integer(l.maxDurationMinutes, "maxDurationMinutes", 1, 10080);
  const tasks = input.tasks.map((raw, i) => {
    object(raw, "task " + i); keysOnly(raw, TASK_KEYS, "task");
    if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) throw new TypeError("invalid task id at index " + i);
    const deps = raw.dependsOn ?? [];
    if (!Array.isArray(deps) || deps.length > 100 || deps.some(x => typeof x !== "string" || !ID_RE.test(x))) throw new TypeError("invalid dependsOn for " + raw.id);
    if (new Set(deps).size !== deps.length || deps.includes(raw.id)) throw new TypeError("duplicate or self dependency for " + raw.id);
    const r = object(raw.resources ?? {}, "resources for " + raw.id); keysOnly(r, RESOURCE_KEYS, "resource");
    return { id: raw.id, dependsOn: [...deps], durationMinutes: integer(raw.durationMinutes, "durationMinutes", 1, 1440),
      priority: integer(raw.priority ?? 0, "priority", -100, 100), cpuUnits: integer(r.cpuUnits ?? 1, "cpuUnits", 1, 64),
      memoryMb: integer(r.memoryMb ?? 128, "memoryMb", 64, 65536) };
  });
  const byId = new Map();
  for (const t of tasks) { if (byId.has(t.id)) throw new TypeError("duplicate task id: " + t.id); byId.set(t.id, t); }
  for (const t of tasks) for (const d of t.dependsOn) if (!byId.has(d)) throw new TypeError("unknown dependency " + d + " for " + t.id);
  const impossible = tasks.filter(t => t.cpuUnits > cpuUnits || t.memoryMb > memoryMb), impossibleIds = new Set(impossible.map(t => t.id));
  const done = new Set(), running = [], schedule = []; let now = 0, usedCpu = 0, usedMemory = 0;
  while (done.size + impossibleIds.size < tasks.length) {
    const ready = tasks.filter(t => !done.has(t.id) && !impossibleIds.has(t.id) && !running.some(x => x.id === t.id) && t.dependsOn.every(d => done.has(d)))
      .sort((a,b) => b.priority-a.priority || a.id.localeCompare(b.id));
    for (const t of ready) {
      if (running.length >= maxParallel) break;
      if (usedCpu+t.cpuUnits <= cpuUnits && usedMemory+t.memoryMb <= memoryMb) {
        const item = {id:t.id,startMinute:now,finishMinute:now+t.durationMinutes,durationMinutes:t.durationMinutes,cpuUnits:t.cpuUnits,memoryMb:t.memoryMb};
        running.push(item); schedule.push(item); usedCpu+=t.cpuUnits; usedMemory+=t.memoryMb;
      }
    }
    if (!running.length) break;
    const next = Math.min(...running.map(x => x.finishMinute)); now = next;
    for (let i=running.length-1;i>=0;i--) if (running[i].finishMinute===next) {
      const [x]=running.splice(i,1); done.add(x.id); usedCpu-=x.cpuUnits; usedMemory-=x.memoryMb;
    }
  }
  const unscheduled = tasks.filter(t => !done.has(t.id)).map(t => ({id:t.id,reason:impossibleIds.has(t.id)?"resource_request_exceeds_capacity":t.dependsOn.some(d=>impossibleIds.has(d))?"dependency_blocked_by_capacity":"dependency_unresolved_or_cycle"}));
  const makespanMinutes = schedule.reduce((m,x)=>Math.max(m,x.finishMinute),0), overTime = makespanMinutes > maxDurationMinutes;
  return {schemaVersion:1,status:unscheduled.length||overTime?"BLOCK":"READY",
    summary:{taskCount:tasks.length,scheduledCount:schedule.length,unscheduledCount:unscheduled.length,makespanMinutes,maxDurationMinutes},
    schedule:schedule.sort((a,b)=>a.startMinute-b.startMinute||a.id.localeCompare(b.id)),unscheduled,
    limits:{maxParallel,cpuUnits,memoryMb,maxDurationMinutes}};
}
