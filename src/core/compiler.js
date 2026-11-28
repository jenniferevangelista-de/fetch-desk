// Compile one recorded session into a recipe, with code only (no model).
//
// For every argument of every step we look for where the value came from:
//   ref       a field of the trigger, or of an earlier step's output
//   formula   a number that is an earlier number times a round ratio, or a date
//             a few days after an earlier date
//   template  text built from earlier values ("Hi {trigger.first_name} ...")
//   const     nothing explains it: kept as typed
// Whatever code cannot prove becomes an ambiguity for a person (or a model,
// if one is switched on) to settle. Nothing is guessed silently.
import { walk, deepEqual, isDate, addDays, round2, getPath, parsePath, money } from './util.js';

const NICE_RATIOS = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 2, 3];
const STOP = new Set(('a an and are as at be but by for from has have hi hello i if in is it its me my no not of on or our please so ' +
  'that the their them then there they this to was we were what when where which who why will with you your yet still just ' +
  'can could would should did does do dont didnt im ive its thanks thank hey got get any some all one two').split(' '));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const FILTERS = {
  money: (v) => money(Number(v)),
  day: (v) => (isDate(v) ? `${MONTHS[Number(v.slice(5, 7)) - 1]} ${Number(v.slice(8, 10))}` : String(v)),
  upper: (v) => String(v).toUpperCase(),
  count: (v) => String(Array.isArray(v) ? v.length : 0),
  list: (v) => (Array.isArray(v) ? v.join(', ') : String(v)),
};

/** The places a value can come from at step i: the trigger and earlier outputs. */
function sources(recording, i) {
  const out = walk(recording.trigger).map((n) => ({ ref: 'trigger.' + n.path, value: n.value, rank: 0 }));
  for (let j = 0; j < i; j++) {
    const output = recording.steps[j].output;
    if (output && typeof output === 'object') out.push({ ref: `step${j}`, value: output, rank: j + 1 });
    for (const n of walk(output)) out.push({ ref: `step${j}.${n.path}`, value: n.value, rank: j + 1 });
  }
  return out;
}

const lastKey = (ref) => {
  const p = parsePath(ref);
  for (let i = p.length - 1; i >= 0; i--) if (typeof p[i] === 'string') return p[i];
  return '';
};

const trivial = (v) => typeof v === 'boolean' || v === 0 || v === 1 || v === '' || v === null ||
  (Array.isArray(v) && v.length === 0) || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);
const isLabel = (v) => typeof v === 'string' && /^[a-z][a-z0-9_-]{0,30}$/i.test(v);

function exactMatches(value, srcs, argName) {
  let hits = srcs.filter((s) => deepEqual(s.value, value));
  if (trivial(value)) hits = hits.filter((s) => lastKey(s.ref) === argName);
  // Objects and lists: keep the shallowest match only (the whole subtree).
  return hits;
}

/** Same value under different field names may differ in production: ask. */
function sameMeaning(hits) {
  const keys = new Set(hits.map((h) => lastKey(h.ref).replace(/^(order_|customer_)/, '').replace(/_?id$/, 'id')));
  return keys.size <= 1;
}

function formulaMatches(value, srcs) {
  const out = [];
  if (typeof value === 'number') {
    for (const s of srcs) {
      if (typeof s.value !== 'number' || s.value === 0 || trivial(s.value)) continue;
      for (const k of NICE_RATIOS) {
        if (round2(s.value * k) === round2(value)) out.push({ kind: 'formula', fn: 'mul', ref: s.ref, k, rank: s.rank });
      }
    }
  }
  if (isDate(value)) {
    for (const s of srcs) {
      if (!isDate(s.value) || s.value === value) continue;
      for (let k = -14; k <= 14; k++) {
        if (k && addDays(s.value, k) === value) out.push({ kind: 'formula', fn: 'addDays', ref: s.ref, k, rank: s.rank });
      }
    }
  }
  return out;
}

function renderVariants(v) {
  if (typeof v === 'number') {
    const out = [{ text: money(v), filter: 'money' }];
    if (!trivial(v)) out.push({ text: String(v), filter: null });
    return out;
  }
  if (isDate(v)) return [{ text: v, filter: null }, { text: FILTERS.day(v), filter: 'day' }];
  if (typeof v === 'string' && v.length >= 3) return [{ text: v, filter: null }];
  return [];
}

function templateFor(text, srcs) {
  const cands = [];
  for (const s of srcs) {
    for (const r of renderVariants(s.value)) cands.push({ ...r, ref: s.ref, rank: s.rank });
  }
  // Longest text first; for the same text, the most recent step wins (today's
  // quote beats last month's total).
  cands.sort((a, b) => b.text.length - a.text.length || b.rank - a.rank);
  let out = text;
  const used = [];
  const holes = [];
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const c of cands) {
    // whole words only, and only in parts of the text not already replaced
    const rx = new RegExp((/^\w/.test(c.text) ? '(?<![\\w.])' : '') + esc(c.text) + (/\w$/.test(c.text) ? '(?![\\w])' : ''), 'g');
    const pieces = out.split(/(\{[^{}]+\})/);
    let changed = false;
    for (let p = 0; p < pieces.length; p += 2) {
      if (rx.test(pieces[p])) {
        rx.lastIndex = 0;
        pieces[p] = pieces[p].replace(rx, `{${c.ref}${c.filter ? '|' + c.filter : ''}}`);
        changed = true;
      }
      rx.lastIndex = 0;
    }
    if (changed) {
      out = pieces.join('');
      used.push(c.ref);
    }
  }
  const leftover = out.replace(/\{[^{}]+\}/g, ' ').match(/\$?\d[\d.,]*/g) || [];
  for (const n of leftover) holes.push(n);
  return { template: out, used, holes };
}

function contentWords(text) {
  return [...new Set(String(text).toLowerCase().replace(/[^a-z0-9'\s#-]/g, ' ').replace(/'/g, '').split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^#?\d+$/.test(w)))];
}

export function bindArg(recording, i, argName, value) {
  const srcs = sources(recording, i);
  const exact = exactMatches(value, srcs, argName);
  if (exact.length) {
    // The closest source wins: the most recent step, then the shortest path.
    exact.sort((a, b) => b.rank - a.rank || a.ref.length - b.ref.length);
    const binding = { kind: 'ref', ref: exact[0].ref };
    const alternatives = exact.slice(1).map((h) => ({ kind: 'ref', ref: h.ref }));
    const ambiguous = exact.length > 1 && !sameMeaning(exact);
    return { binding, alternatives, ambiguity: ambiguous ? 'multiple-sources' : null };
  }
  const formulas = formulaMatches(value, srcs);
  if (formulas.length) {
    formulas.sort((a, b) => a.rank - b.rank);
    const [first, ...rest] = formulas.map(({ rank, ...f }) => f);
    return { binding: first, alternatives: rest, ambiguity: rest.length ? 'multiple-formulas' : 'formula-guess' };
  }
  if (typeof value === 'string' && value.length > 12) {
    const t = templateFor(value, srcs);
    if (t.used.length) {
      return {
        binding: { kind: 'template', template: t.template },
        alternatives: [{ kind: 'const', value }],
        ambiguity: t.holes.length ? 'numbers-in-text' : null,
        holes: t.holes,
      };
    }
  }
  const unexplained = !(isLabel(value) || trivial(value) || (typeof value === 'string' && value.length > 12));
  return { binding: { kind: 'const', value }, alternatives: [], ambiguity: unexplained ? 'constant' : null };
}

const brief = (v) => { const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v); return s.length > 48 ? s.slice(0, 45) + '…' + s.slice(-1) : s; };

function explain(kind, step, arg, value, b) {
  switch (kind) {
    case 'multiple-sources': return `"${arg}" = ${brief(value)} appears in more than one place. Which one should it follow?`;
    case 'multiple-formulas': return `"${arg}" = ${value} fits more than one rule. Which rule is it?`;
    case 'formula-guess': return `"${arg}" = ${value} looks like ${describeBinding(b)}. Is that the rule?`;
    case 'numbers-in-text': return `The text of "${arg}" has numbers code could not trace (${b.holes.join(', ')}). Fixed, or should they change per case?`;
    case 'constant': return `"${arg}" = ${brief(value)} is not in the message or in any earlier result. Always this value?`;
    case 'when': return b && b.concession ? `Step ${step + 1} (${arg}) gives something away. Always, or only in some cases?` : `Step ${step + 1} (${arg}) has consequences outside. Always, or only in some cases?`;
    case 'matcher': return 'Which words tell this kind of request apart from others?';
    default: return kind;
  }
}

export function describeBinding(b) {
  if (!b) return '';
  if (b.kind === 'ref') return b.ref;
  if (b.kind === 'const') return 'constant ' + JSON.stringify(b.value);
  if (b.kind === 'template') return 'template';
  if (b.kind === 'formula' && b.fn === 'mul') return `${b.ref} × ${b.k}`;
  if (b.kind === 'formula' && b.fn === 'addDays') return `${b.ref} ${b.k > 0 ? '+' : '-'} ${Math.abs(b.k)} days`;
  return JSON.stringify(b);
}

/**
 * recording -> draft recipe { steps, matcher, ambiguities }.
 * `toolbox.tools[name]` may declare { kind: 'concession' | 'irreversible' | 'read', defaultPolicy }.
 */
export function compile(recording, toolbox) {
  const ambiguities = [];
  const steps = recording.steps.map((s, i) => {
    const spec = toolbox.tools[s.tool] || {};
    const args = {};
    for (const [name, value] of Object.entries(s.args)) {
      const r = bindArg(recording, i, name, value);
      args[name] = { binding: r.binding, alternatives: r.alternatives, taught: value };
      if (r.ambiguity) {
        ambiguities.push({ id: `${i}.${name}`, step: i, arg: name, kind: r.ambiguity, question: explain(r.ambiguity, i, name, value, { ...r.binding, holes: r.holes }), options: [r.binding, ...r.alternatives] });
      }
    }
    if (spec.kind === 'concession' || spec.askWhen) {
      ambiguities.push({ id: `${i}.when`, step: i, arg: s.tool, kind: 'when', question: explain('when', i, s.tool, null, { concession: spec.kind === 'concession' }), options: [{ kind: 'always' }, { kind: 'onlyIf' }] });
    }
    return {
      tool: s.tool,
      args,
      irreversible: !!spec.irreversible,
      policy: spec.defaultPolicy ? { ...spec.defaultPolicy } : { mode: spec.irreversible ? 'always' : 'never' },
      onlyIf: null,
    };
  });
  const words = typeof recording.trigger.text === 'string' ? contentWords(recording.trigger.text) : [];
  const requires = new Set();
  for (const st of steps) {
    for (const a of Object.values(st.args)) {
      const refs = a.binding.kind === 'template' ? [...a.binding.template.matchAll(/\{([^}|]+)/g)].map((m) => m[1]) : [a.binding.ref];
      for (const r of refs) if (r && r.startsWith('trigger.')) requires.add(r.split(/[.[]/).slice(0, 2).join('.'));
    }
  }
  const matcher = { kind: recording.trigger.kind, requires: [...requires], any: [], none: [] };
  if (words.length) ambiguities.push({ id: 'matcher', kind: 'matcher', question: explain('matcher'), options: words });
  return {
    id: null,
    name: null,
    scenario: recording.scenario,
    taughtFrom: recording,
    steps,
    matcher,
    ambiguities,
    enabled: false,
    compiledBy: 'code',
  };
}

/**
 * Apply the answers a person (or a model) gave.
 * res = { name, description, matcher: {any, none}, args: {"2.percent": binding},
 *         onlyIf: {"2": cond}, policies: {"3": policy} }
 */
export function resolve(draft, res) {
  const r = structuredClone(draft);
  if (res.id) r.id = res.id;
  if (res.name) r.name = res.name;
  if (res.description) r.description = res.description;
  if (res.matcher) Object.assign(r.matcher, res.matcher);
  for (const [key, binding] of Object.entries(res.args || {})) {
    const [i, name] = key.split('.');
    r.steps[Number(i)].args[name].binding = binding;
  }
  for (const [i, cond] of Object.entries(res.onlyIf || {})) r.steps[Number(i)].onlyIf = cond;
  for (const [i, pol] of Object.entries(res.policies || {})) r.steps[Number(i)].policy = pol;
  const settled = new Set([
    ...Object.keys(res.args || {}),
    ...Object.keys(res.onlyIf || {}).map((i) => `${i}.when`),
    ...(res.matcher ? ['matcher'] : []),
    ...(res.settled || []),
  ]);
  r.resolved = r.ambiguities.filter((a) => settled.has(a.id)).map((a) => a.id);
  r.open = r.ambiguities.filter((a) => !settled.has(a.id)).map((a) => a.id);
  r.resolvedBy = res.by || 'owner';
  return r;
}

export { getPath };
