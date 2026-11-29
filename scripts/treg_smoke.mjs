// Real calls to Treg (partner tool) as the backup web provider, through the same guards the agent uses.
// Failure drill: Keenable is made unreachable on purpose, so every web call falls to Treg.
//   TREG_TOKEN=... node scripts/treg_smoke.mjs      (treg.to account; new accounts get a small free credit)
// Each Treg call is capped at US$ 0.01 (X-Treg-Route-Max-Cost). Writes bench/treg_results.json:
// what was sent, who served it, what it cost, and what the guards blocked before anything left.
import { writeFileSync } from 'node:fs';
import { keenableClient, tregClient, withBackup, webTools, TREG_MAX_COST_USD } from '../src/core/web.js';
import { guardedCall } from '../src/core/guard.js';
import { AuditLog } from '../src/core/audit.js';

const treg = tregClient();
if (!treg) { console.error('Needs TREG_TOKEN (treg.to, Getting started, Your API key).'); process.exit(2); }
const keenableDown = keenableClient({ apiKey: '', fetchImpl: async () => { throw new Error('connection refused (failure drill)'); } });
const audit = new AuditLog();
const call = guardedCall({ tools: webTools(withBackup(keenableDown, treg), { privateWords: ['Mark Dalton', 'Mark', 'Thor'] }), ctx: {} }, audit);

const steps = [];
async function step(label, tool, args) {
  const t0 = performance.now();
  let out;
  try { out = await call(tool, args); } catch (e) { out = { error: String(e.message || e) }; }
  const ms = Math.round(performance.now() - t0);
  steps.push({ label, tool, args, ms, blocked: !!out.blocked, why: out.why, served_by: out.via, provider: out.served_by, cost_usd: out.cost_usd, fallback: out.fallback, results: (out.results || []).map((r) => ({ url: r.url, title: r.title, chars: (r.content || r.snippet || '').length, withheld: !!r.withheld })), error: out.error });
  console.log(`${label}: ${out.blocked ? 'BLOCKED (' + out.why + ')' : out.error ? 'error ' + out.error : `${(out.results || []).length} result(s) from ${out.via} (${out.served_by}), US$ ${out.cost_usd}`} in ${ms} ms`);
  return out;
}

// The pet shop's new case: a customer says a new bed smells. The agent may check the general fact, never the customer.
await step('a query with the customer name (must be blocked, nothing sent to either provider)', 'web_search', { query: 'Mark Dalton bed smells refund' });
const s = await step('the general fact, Keenable down: Treg serves it', 'web_search', { query: 'new memory foam dog bed chemical smell how long airing out' });
const first = s.results?.find((r) => r.url?.startsWith('https://') && !r.withheld);
if (first) await step('read the top page through Treg', 'read_page', { url: first.url });
await step('an http page (must be blocked)', 'read_page', { url: 'http://example.org/' });

const spent = steps.reduce((a, x) => a + (Number(x.cost_usd) || 0), 0);
const report = {
  at: new Date().toISOString(),
  drill: 'Keenable unreachable on purpose; Treg is the backup',
  cap_per_call_usd: TREG_MAX_COST_USD,
  endpoints: 'POST https://treg.to/call/treg.web.search, /call/treg.web.extract (routed: Treg picks the provider)',
  steps,
  spent_usd: Math.round(spent * 1e6) / 1e6,
  audit: audit.entries.map((e) => ({ kind: e.kind, tool: e.data.tool || e.data.what, rule: e.data.rule, served_by: e.data.served_by, cost_usd: e.data.cost_usd })),
};
writeFileSync(new URL('../bench/treg_results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
const real = steps.filter((x) => !x.blocked && !x.error && x.results.length && x.served_by === 'Treg').length;
console.log(`${real} real call(s) served by Treg with Keenable down, ${steps.filter((x) => x.blocked).length} blocked by the guards before leaving, US$ ${report.spent_usd} spent. bench/treg_results.json written.`);
if (!real) process.exitCode = 1;
