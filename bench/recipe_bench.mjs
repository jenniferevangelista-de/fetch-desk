// Measures the recipe side: time per case (0 tokens), backtest results and
// kill switch latency. Writes bench/recipe_results.json. Agent numbers come
// from bench/agent_bench.mjs (real model calls) and are merged in RESULTS.md.
import { writeFileSync } from 'node:fs';
import * as pet from '../src/scenarios/petshop/index.js';
import * as judge from '../src/scenarios/judge/index.js';
import { run } from '../src/core/runtime.js';
import { route } from '../src/core/router.js';
import { backtest } from '../src/core/backtest.js';
import { KillSwitch } from '../src/core/killswitch.js';
import { now } from '../src/core/util.js';

const REPS = Number(process.env.REPS || 300);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const p95 = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * 0.95)]; };
const r3 = (x) => Math.round(x * 1000) / 1000;

const petRecipes = Object.values(await pet.buildAll()).map((x) => ({ ...x.recipe, enabled: true }));
const judgeRecipe = { ...(await judge.buildRecipe()).recipe, enabled: true };

async function timeCase(id, trigger, recipes, makeTb, escalate) {
  const r = route(trigger, recipes, { escalate });
  if (!r.recipe) return { id, to: 'agent', why: r.why };
  const ms = [];
  let status;
  for (let i = 0; i < REPS; i++) {
    const tb = makeTb();
    const t0 = now();
    const res = await run(r.recipe, trigger, tb, {});
    ms.push(now() - t0);
    status = res.status;
  }
  return { id, recipe: r.recipe.id, status, tokens: 0, median_ms: r3(median(ms)), p95_ms: r3(p95(ms)), reps: REPS };
}

const cases = [];
for (const m of pet.INBOX) cases.push(await timeCase(m.id, m.trigger, petRecipes, () => pet.makePetshop(), pet.ESCALATE));
for (const s of judge.INBOX) cases.push(await timeCase(s.id, s.trigger, [judgeRecipe], () => judge.makeJudge(), []));

const backtests = [];
for (const r of petRecipes) backtests.push(await backtest(r, pet.HISTORY[r.id], pet.historyToolbox));
backtests.push(await backtest(judgeRecipe, judge.HISTORY['pre-check'], judge.historyToolbox));

// Kill switch: tools take 200 ms each (like a slow carrier API); stop at a random moment.
const lat = [];
for (let i = 0; i < 60; i++) {
  const kill = new KillSwitch();
  const tb = pet.makePetshop({ latencyMs: 200 });
  const m = pet.INBOX[0];
  const p = run(petRecipes.find((r) => r.id === 'late-order'), m.trigger, tb, { kill });
  await new Promise((r) => setTimeout(r, 20 + Math.random() * 500));
  kill.engage('bench');
  const res = await p;
  if (res.status === 'halted') lat.push(res.haltLatencyMs);
}

const out = {
  measured_at: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  recipe_cases: cases,
  backtest: backtests.map((b) => ({ recipe: b.recipe, compared: b.compared, same: b.same, different: b.different, rows: b.rows.map((r) => ({ id: r.id, verdict: r.verdict, reasons: r.reasons, paused: r.paused, note: r.note })) })),
  backtest_total: { compared: backtests.reduce((n, b) => n + b.compared, 0), same: backtests.reduce((n, b) => n + b.same, 0) },
  kill_switch: { trials: lat.length, median_ms: r3(median(lat)), p95_ms: r3(p95(lat)), max_ms: r3(Math.max(...lat)) },
  cost_usd: 0,
};
writeFileSync(new URL('./recipe_results.json', import.meta.url), JSON.stringify(out, null, 1));
const rc = cases.filter((c) => c.recipe);
console.log(`recipe cases: ${rc.length}, median of medians ${r3(median(rc.map((c) => c.median_ms)))} ms, 0 tokens`);
console.log(`backtest: ${out.backtest_total.same}/${out.backtest_total.compared} same`);
console.log(`kill switch: median ${out.kill_switch.median_ms} ms, p95 ${out.kill_switch.p95_ms} ms over ${lat.length} stops`);
