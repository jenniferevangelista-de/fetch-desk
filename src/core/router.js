// Decide who handles a new case: an enabled recipe (0 tokens) or the agent.
// Code only. Two matching recipes, or none, means the agent takes it.
import { getPath } from './util.js';
import { inspect } from './intake.js';

const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '');

export function matches(recipe, trigger) {
  const m = recipe.matcher || {};
  if (m.kind && m.kind !== trigger.kind) return { ok: false, why: `kind is ${trigger.kind}, recipe needs ${m.kind}` };
  for (const r of m.requires || []) {
    if (getPath({ trigger }, r) == null) return { ok: false, why: `missing ${r}` };
  }
  const text = norm(trigger.text);
  const hitNone = (m.none || []).find((w) => text.includes(norm(w)));
  if (hitNone) return { ok: false, why: `contains "${hitNone}", which this recipe never handles` };
  if ((m.any || []).length) {
    const hit = m.any.find((w) => text.includes(norm(w)));
    if (!hit) return { ok: false, why: 'none of the trigger words appear' };
    return { ok: true, why: `the words "${hit}"` };
  }
  return { ok: true, why: `it is a ${trigger.kind}` };
}

/** Case-level escalation words (shouting, legal threats, "all my money")
 *  send the case to the agent even if a recipe would match. */
export function route(trigger, recipes, { escalate = [], intake = true } = {}) {
  const text = norm(trigger.text);
  if (intake && trigger.text) {
    const seen = inspect(trigger.text);
    if (seen.hold) return { to: 'person', recipe: null, why: `held for a person: ${seen.why}. Nothing in it was followed`, findings: seen.findings };
  }
  // An entry is a word, a RegExp, or { rx, label } for a readable reason.
  const esc = escalate.find((w) => (w instanceof RegExp ? w.test(trigger.text || '') : w.rx ? w.rx.test(trigger.text || '') : text.includes(norm(w))));
  if (esc) return { to: 'agent', recipe: null, why: `escalation sign: ${esc.label || (esc instanceof RegExp ? esc.source : '"' + esc + '"')}` };
  const live = recipes.filter((r) => r.enabled);
  const hits = live.map((r) => ({ r, m: matches(r, trigger) })).filter((x) => x.m.ok);
  if (hits.length === 1) return { to: 'recipe', recipe: hits[0].r, why: hits[0].m.why };
  if (hits.length > 1) return { to: 'agent', recipe: null, why: `${hits.length} recipes match (${hits.map((h) => h.r.name).join(', ')}): a person or the agent decides` };
  return { to: 'agent', recipe: null, why: 'no recipe matches this case' };
}
