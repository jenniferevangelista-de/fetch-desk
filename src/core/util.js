// Small helpers shared by the engine. No dependencies.

export const now = () => (globalThis.performance ? performance.now() : Date.now());

/** JSON with sorted keys, so the same object always hashes the same way. */
export function canonical(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

export const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function deepEqual(a, b) {
  return canonical(a) === canonical(b);
}

/** Read a value at "a.b[0].c" (or ["a","b",0,"c"]). */
export function getPath(obj, path) {
  const parts = Array.isArray(path) ? path : parsePath(path);
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

export function parsePath(path) {
  if (!path) return [];
  const out = [];
  const re = /\["((?:[^"\\]|\\.)*)"\]|\[(\d+)\]|([^.[\]]+)/g;
  let m;
  while ((m = re.exec(String(path)))) out.push(m[1] !== undefined ? JSON.parse('"' + m[1] + '"') : m[2] !== undefined ? Number(m[2]) : m[3]);
  return out;
}

/** ["a", 0, "README.md"] -> a[0]["README.md"] */
export function formatPath(parts) {
  return parts.reduce((s, p) => {
    if (typeof p === 'number') return `${s}[${p}]`;
    if (!/^[A-Za-z_$][\w$-]*$/.test(p)) return `${s}[${JSON.stringify(p)}]`;
    return s ? `${s}.${p}` : p;
  }, '');
}

/** Every node (leaf or subtree) with its path. Subtrees are offered so a step can
 *  receive a whole object or list from an earlier step. */
export function walk(obj, base = [], out = []) {
  if (obj === undefined) return out;
  if (base.length) out.push({ path: formatPath(base), value: obj });
  if (obj && typeof obj === 'object') {
    if (Array.isArray(obj)) obj.forEach((v, i) => walk(v, [...base, i], out));
    else for (const k of Object.keys(obj)) walk(obj[k], [...base, k], out);
  }
  return out;
}

export const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function addDays(date, k) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + k);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

export const round2 = (x) => Math.round(x * 100) / 100;

export const money = (x) => '$' + round2(x).toFixed(2);
