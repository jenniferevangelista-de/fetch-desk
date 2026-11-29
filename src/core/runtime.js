// Run a recipe on a new case: no model, no tokens. Every step is checked
// against the kill switch, its run condition and its approval policy, and
// every call lands in the hash-chained audit trail.
import { getPath, parsePath, addDays, round2, clone, now } from './util.js';
import { FILTERS } from './compiler.js';
import { Halted } from './killswitch.js';

export function resolveRef(ref, scope) {
  const [head, ...rest] = parsePath(ref);
  return getPath(scope[head], rest);
}

/** Render a template. A sentence whose value is missing (its step was skipped)
 *  is dropped whole, instead of printing "undefined" to a customer. */
export function renderTemplate(template, scope) {
  const sentences = splitSentences(template);
  const out = [];
  for (const s of sentences) {
    let missing = false;
    const text = s.replace(/\{([^{}|]+)(?:\|(\w+))?\}/g, (_, ref, filter) => {
      const v = resolveRef(ref, scope);
      if (v === undefined || v === null) { missing = true; return ''; }
      return filter && FILTERS[filter] ? FILTERS[filter](v) : typeof v === 'object' ? JSON.stringify(v) : String(v);
    });
    if (!missing) out.push(text);
  }
  return out.join('').trim();
}

/** Split after . ! ? followed by a space (or the end), never inside {placeholders}. */
export function splitSentences(t) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === '\n' || ('.!?'.includes(ch) && (i + 1 === t.length || /\s/.test(t[i + 1]))))) {
      let j = i + 1;
      while (j < t.length && /[ \t]/.test(t[j])) j++;
      out.push(t.slice(start, j));
      start = j;
      i = j - 1;
    }
  }
  if (start < t.length) out.push(t.slice(start));
  return out;
}

export function evalBinding(b, scope) {
  switch (b.kind) {
    case 'ref': return clone(resolveRef(b.ref, scope));
    case 'const': return clone(b.value);
    case 'template': return renderTemplate(b.template, scope);
    case 'formula': {
      const v = resolveRef(b.ref, scope);
      if (b.fn === 'mul') return round2(Number(v) * b.k);
      if (b.fn === 'addDays') return addDays(v, b.k);
      throw new Error('unknown formula ' + b.fn);
    }
    default: throw new Error('unknown binding ' + b.kind);
  }
}

export function evalCond(cond, scope) {
  if (!cond) return true;
  if (cond.all) return cond.all.every((c) => evalCond(c, scope));
  if (cond.any) return cond.any.some((c) => evalCond(c, scope));
  const left = resolveRef(cond.left, scope);
  const right = cond.right;
  switch (cond.op) {
    case '>': return Number(left) > right;
    case '>=': return Number(left) >= right;
    case '<': return Number(left) < right;
    case '<=': return Number(left) <= right;
    case '==': return left === right;
    case '!=': return left !== right;
    case 'truthy': return Array.isArray(left) ? left.length > 0 : !!left;
    case 'falsy': return Array.isArray(left) ? left.length === 0 : !left;
    default: throw new Error('unknown op ' + cond.op);
  }
}

export function describeCond(c) {
  if (!c) return 'always';
  if (c.all) return c.all.map(describeCond).join(' and ');
  if (c.any) return c.any.map(describeCond).join(' or ');
  if (c.op === 'truthy') return `${c.left} is not empty`;
  if (c.op === 'falsy') return `${c.left} is empty`;
  return `${c.left} ${c.op} ${JSON.stringify(c.right)}`;
}

/** never | always | when(cond). `args.x` in a condition means this step's own argument. */
export function needsApproval(step, scope, args) {
  const p = step.policy || { mode: 'never' };
  // Floor enforced here, whatever the rule says: an irreversible step (charge a card, refund,
  // flag a team) can never be set to "never ask". It keeps "always" or a person's condition.
  if (step.irreversible && p.mode !== 'always' && !(p.mode === 'when' && p.when)) return { need: true, why: p.label || 'an irreversible step always has a rule; "never ask" is not allowed' };
  if (p.mode === 'always') return { need: true, why: p.label || 'this step always asks first' };
  if (p.mode === 'when' && evalCond(p.when, { ...scope, args })) return { need: true, why: p.label || describeCond(p.when) };
  return { need: false };
}

const summarize = (out) => {
  const s = typeof out === 'string' ? out : JSON.stringify(out);
  return s && s.length > 140 ? s.slice(0, 137) + '...' : s;
};

/**
 * Run (or continue) a recipe.
 * opts: { audit, kill, dryRun, approvals: { [stepIndex]: 'approved'|'rejected' }, resumeFrom }
 * Returns { status: 'done'|'awaiting_approval'|'rejected'|'halted'|'failed', actions, scope, at, ms }
 */
export async function run(recipe, trigger, toolbox, opts = {}) {
  const { audit, kill, dryRun = false } = opts;
  const approvals = opts.approvals || {};
  const t0 = now();
  const state = opts.resumeFrom ? clone(opts.resumeFrom) : { scope: { trigger: clone(trigger) }, actions: [], next: 0 };
  const scope = state.scope;
  let inFlight = null;
  let at = state.next;
  if (!opts.resumeFrom) audit?.write('run_start', { recipe: recipe.id, mode: dryRun ? 'backtest' : 'production', tokens: 0 });
  try {
    for (let i = state.next; i < recipe.steps.length; i++) {
      at = i;
      kill?.check();
      const step = recipe.steps[i];
      if (!evalCond(step.onlyIf, scope)) {
        audit?.write('skip', { step: i, tool: step.tool, why: 'condition not met: ' + describeCond(step.onlyIf) });
        scope['step' + i] = undefined;
        continue;
      }
      let args = {};
      for (const [name, a] of Object.entries(step.args)) args[name] = evalBinding(a.binding, scope);
      const gate = needsApproval(step, scope, args);
      if (gate.need && approvals[i] === 'skipped') {
        audit?.write('approval', { step: i, tool: step.tool, decision: 'skipped', by: opts.approver || 'owner' });
        scope['step' + i] = undefined;
        continue;
      }
      if (gate.need && approvals[i] === 'approved' && opts.overrides?.[i]) {
        audit?.write('edited', { step: i, tool: step.tool, from: args, to: opts.overrides[i], by: opts.approver || 'owner' });
        args = { ...args, ...opts.overrides[i] };
      }
      if (gate.need && approvals[i] !== 'approved') {
        if (approvals[i] === 'rejected') {
          audit?.write('approval', { step: i, tool: step.tool, decision: 'rejected', by: opts.approver || 'owner' });
          return { status: 'rejected', at: i, actions: state.actions, scope, ms: now() - t0 };
        }
        audit?.write('approval_requested', { step: i, tool: step.tool, args, why: gate.why });
        return { status: 'awaiting_approval', at: i, why: gate.why, pending: { tool: step.tool, args }, state: { scope, actions: state.actions, next: i }, actions: state.actions, scope, ms: now() - t0 };
      }
      if (gate.need) audit?.write('approval', { step: i, tool: step.tool, decision: 'approved', by: opts.approver || 'owner' });
      const spec = toolbox.tools[step.tool];
      audit?.write('tool_call', { step: i, tool: step.tool, args, dry_run: dryRun && !!spec.mutates });
      let output;
      inFlight = step.tool;
      if (dryRun && spec.mutates) output = spec.simulate ? spec.simulate(args, toolbox.ctx) : { simulated: true };
      else output = kill ? await kill.race(spec.run(clone(args), toolbox.ctx)) : await spec.run(clone(args), toolbox.ctx);
      inFlight = null;
      kill?.check();
      scope['step' + i] = clone(output);
      state.actions.push({ tool: step.tool, args });
      audit?.write('tool_result', { step: i, tool: step.tool, summary: summarize(output) });
    }
    const ms = now() - t0;
    audit?.write('run_end', { recipe: recipe.id, status: 'done', ms: round2(ms), tokens: 0 });
    return { status: 'done', actions: state.actions, scope, ms };
  } catch (e) {
    if (e instanceof Halted) {
      const latency = kill.acknowledge();
      if (inFlight) audit?.write('tool_cancelled', { tool: inFlight, why: 'stopped mid-call; its result is discarded and never used' });
      audit?.write('halt', { recipe: recipe.id, why: e.reason, latency_ms: round2(latency) });
      return { status: 'halted', actions: state.actions, scope, ms: now() - t0, haltLatencyMs: latency };
    }
    // Anything else (an outside service down, a bad answer) stops the run at this step. The steps
    // before it stay done, nothing after it runs, and the run is saved so a person can retry from
    // this exact step: no step is ever done twice, and the rest of the queue goes on.
    const step = recipe.steps[at];
    const why = `${step?.tool || 'step ' + at} failed: ${String(e?.message || e).slice(0, 200)}`;
    audit?.write('step_failed', { recipe: recipe.id, step: at, tool: step?.tool, why, in_flight: inFlight === step?.tool });
    return { status: 'failed', at, why, pending: { tool: step?.tool }, state: { scope, actions: state.actions, next: at }, actions: state.actions, scope, ms: now() - t0 };
  }
}
