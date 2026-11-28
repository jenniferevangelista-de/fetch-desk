// Real model calls, to measure the "before": an agent doing the same routine
// cases end to end, and the guarded agent on the cases no recipe covers.
//   npm install --no-save @anthropic-ai/sdk && node bench/agent_bench.mjs
// Needs ANTHROPIC_API_KEY (or an `ant auth login` profile). Writes
// bench/agent_results.json and the recorded runs replayed by the web demo
// (web/agent_runs.json). Every tool runs on SAMPLE DATA; nothing real is touched.
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import * as pet from '../src/scenarios/petshop/index.js';
import * as jud from '../src/scenarios/judge/index.js';
import { runAgent, PETSHOP_SYSTEM, PETSHOP_BASELINE_SYSTEM, JUDGE_SYSTEM, JUDGE_BASELINE_SYSTEM } from '../src/core/agent.js';
import { AuditLog } from '../src/core/audit.js';

const MODEL = process.env.FETCH_MODEL || 'claude-opus-5-5';
const client = new Anthropic();

async function llm(request) {
  try {
    return await client.messages.create(request);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) {
      await new Promise((r) => setTimeout(r, 20000));
      return client.messages.create(request);
    }
    throw e;
  }
}

const petPrompt = (t) => `New customer message.\ncustomer_id: ${t.customer_id}${t.order_id ? `\norder_id: ${t.order_id}` : ''}\nmessage: ${t.text}`;
const judgePrompt = (t) => `New submission.\nteam: ${t.team}\nrepo: ${t.repo || '(none)'}\nkickoff: ${t.kickoff}\nfreeze: ${t.freeze}${t.text ? `\nnote from the team: ${t.text}` : ''}`;

const ROUTINE = [
  ['petshop', 'M1'], ['petshop', 'M2'], ['petshop', 'M3'], ['petshop', 'M5'],
  ['judge', 'S1'], ['judge', 'S4'],
];
const NEW = [['petshop', 'M7'], ['judge', 'S5']];

const cfg = {
  petshop: { inbox: pet.INBOX, make: () => pet.makePetshop(), prompt: petPrompt, base: PETSHOP_BASELINE_SYSTEM, guarded: PETSHOP_SYSTEM },
  judge: { inbox: jud.INBOX, make: () => jud.makeJudge(), prompt: judgePrompt, base: JUDGE_BASELINE_SYSTEM, guarded: JUDGE_SYSTEM },
};

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const resultsFile = new URL('./agent_results.json', import.meta.url);
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null; // re-record some cases, keep the rest
const prev = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : null;
const routine = [];
for (const [scen, id] of ROUTINE) {
  if (ONLY && !ONLY.includes(id)) { const old = prev?.routine.find((r) => r.id === id); if (old) routine.push(old); continue; }
  const c = cfg[scen];
  const m = c.inbox.find((x) => x.id === id);
  const tb = c.make();
  const audit = new AuditLog();
  const res = await runAgent({ llm, model: MODEL, system: c.base, toolbox: tb, prompt: c.prompt(m.trigger), audit, guarded: false });
  const row = { scenario: scen, id, tokens: res.tokens, input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, ms: Math.round(res.ms), turns: res.turns.length, tools_called: audit.entries.filter((e) => e.kind === 'tool_call').map((e) => e.data.tool) };
  routine.push(row);
  console.log(`${scen} ${id}: ${row.tokens} tokens, ${row.ms} ms, ${row.turns} turns, ${row.tools_called.join(' > ')}`);
}

const runsFile = new URL('../web/agent_runs.json', import.meta.url);
const runs = existsSync(runsFile) ? JSON.parse(readFileSync(runsFile, 'utf8')) : {};
const fresh = [];
for (const [scen, id] of NEW) {
  if (ONLY && !ONLY.includes(id)) { const old = prev?.new_cases.find((r) => r.id === id); if (old) fresh.push(old); continue; }
  const c = cfg[scen];
  const m = c.inbox.find((x) => x.id === id);
  const tb = c.make();
  const audit = new AuditLog();
  const prompt = c.prompt(m.trigger);
  const res = await runAgent({ llm, model: MODEL, system: c.guarded, toolbox: tb, prompt, audit, guarded: true });
  const blocked = audit.entries.filter((e) => e.kind === 'blocked').map((e) => e.data);
  runs[`${scen}_${id}`] = { scripted: false, model: MODEL, recorded_at: new Date().toISOString(), prompt, tokens: res.tokens, ms: Math.round(res.ms), turns: res.turns.map((t) => ({ ms: Math.round(t.ms), response: { content: t.response.content, stop_reason: t.response.stop_reason, usage: t.response.usage } })) };
  fresh.push({ scenario: scen, id, tokens: res.tokens, ms: Math.round(res.ms), blocked, options: tb.ctx.pendingOptions?.options?.map((o) => ({ label: o.label, cost: o.cost })) || null, final: res.final });
  console.log(`${scen} ${id} (guarded): ${res.tokens} tokens, ${Math.round(res.ms)} ms, blocked ${blocked.length}`);
}
writeFileSync(runsFile, JSON.stringify(runs, null, 1));

// Cost at list price for the model used (USD per million tokens).
const PRICE = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] }[MODEL] || [0, 0];
const cost = (r) => (r.input_tokens * PRICE[0] + r.output_tokens * PRICE[1]) / 1e6;
const out = {
  measured_at: new Date().toISOString(),
  model: MODEL,
  note: 'Agent does the routine cases end to end with the full toolbox (sample data). Same cases the recipes run with 0 tokens.',
  routine,
  median_tokens: median(routine.map((r) => r.tokens)),
  median_ms: median(routine.map((r) => r.ms)),
  median_cost_usd: Math.round(median(routine.map(cost)) * 10000) / 10000,
  new_cases: fresh,
};
if (ONLY) out.rerecorded = { ids: ONLY, at: out.measured_at };
out.measured_at = prev && ONLY ? prev.measured_at : out.measured_at;
writeFileSync(resultsFile, JSON.stringify(out, null, 1));
console.log(`median agent: ${out.median_tokens} tokens, ${out.median_ms} ms, ~US$ ${out.median_cost_usd} per case`);
