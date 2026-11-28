// Before a recipe goes live, replay it on past cases of the same kind and
// compare with what the person actually did. Every difference gets a reason.
// Backtests never touch the outside world: tools that change things are simulated.
import { run } from './runtime.js';
import { matches } from './router.js';
import { deepEqual, money } from './util.js';

const TEXT_ARGS = new Set(['text', 'message', 'note', 'body']);

/** Facts we compare inside free text: amounts, percentages, codes. Wording is not compared. */
export function facts(text) {
  const s = String(text || '');
  return [...new Set([
    ...(s.match(/\$\d[\d,]*(?:\.\d{2})?/g) || []),
    ...(s.match(/\b\d{1,3}%/g) || []),
    ...(s.match(/\b[A-Z]{2,}-[A-Z0-9-]{3,}\b/g) || []),
  ])].sort();
}

function compareArgs(owner, mine) {
  const diffs = [];
  for (const k of new Set([...Object.keys(owner.args || {}), ...Object.keys(mine.args || {})])) {
    const a = owner.args?.[k];
    const b = mine.args?.[k];
    if (TEXT_ARGS.has(k) && typeof a === 'string' && typeof b === 'string') {
      const fa = facts(a);
      const fb = facts(b);
      if (!deepEqual(fa, fb)) diffs.push({ arg: k, owner: fa.join(' ') || '(no amounts)', recipe: fb.join(' ') || '(no amounts)', text: true });
    } else if (!deepEqual(a, b)) {
      diffs.push({ arg: k, owner: a, recipe: b });
    }
  }
  return diffs;
}

const show = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : money(v)) : JSON.stringify(v));

/**
 * cases: [{ id, trigger, owner: [{tool, args}], note? }]
 * makeToolbox(case) -> a fresh toolbox seeded for that case
 */
export async function backtest(recipe, cases, makeToolbox) {
  const rows = [];
  for (const c of cases) {
    const m = matches({ ...recipe, enabled: true }, c.trigger);
    if (!m.ok) {
      rows.push({ id: c.id, verdict: 'not_matched', reasons: [`the recipe would not pick this case up: ${m.why}`], note: c.note });
      continue;
    }
    // Run until done, noting every step that would have stopped for approval.
    const paused = [];
    const approvals = {};
    let res;
    for (;;) {
      res = await run(recipe, c.trigger, makeToolbox(c), { dryRun: true, approvals });
      if (res.status !== 'awaiting_approval') break;
      paused.push(`${res.pending.tool}: ${res.why}`);
      approvals[res.at] = 'approved';
    }
    const reasons = [];
    const ownerTools = c.owner.map((a) => a.tool);
    const mine = res.actions;
    const used = new Set();
    for (const oa of c.owner) {
      const idx = mine.findIndex((ma, j) => !used.has(j) && ma.tool === oa.tool);
      if (idx === -1) {
        reasons.push(`the person did ${oa.tool}; the recipe skipped it${skipWhy(recipe, oa.tool)}`);
        continue;
      }
      used.add(idx);
      for (const d of compareArgs(oa, mine[idx])) {
        reasons.push(d.text
          ? `${oa.tool}.${d.arg}: the reply states ${d.owner}, the recipe states ${d.recipe}`
          : `${oa.tool}.${d.arg}: person ${show(d.owner)}, recipe ${show(d.recipe)}`);
      }
    }
    mine.forEach((ma, j) => {
      if (!used.has(j) && !ownerTools.includes(ma.tool)) reasons.push(`the recipe would also do ${ma.tool}; the person did not`);
    });
    const verdict = reasons.length ? 'different' : 'same';
    rows.push({ id: c.id, verdict, reasons, paused, note: c.note, ms: res.ms });
  }
  const same = rows.filter((r) => r.verdict === 'same').length;
  const compared = rows.filter((r) => r.verdict !== 'not_matched').length;
  return { recipe: recipe.id, total: rows.length, compared, same, different: compared - same, notMatched: rows.length - compared, rows };
}

function skipWhy(recipe, tool) {
  const st = recipe.steps.find((s) => s.tool === tool);
  return st && st.onlyIf ? ' (its condition was not met)' : '';
}
