// Real calls to Keenable (partner tool), through the same guards the agent uses.
//   node scripts/keenable_smoke.mjs        (keyless; KEENABLE_API_KEY in the environment uses the keyed endpoints)
// Writes bench/keenable_results.json: what was sent, what came back (trimmed), timings, and what the guards blocked.
import { writeFileSync } from 'node:fs';
import { keenableClient, webTools } from '../src/core/web.js';
import { guardedCall } from '../src/core/guard.js';
import { AuditLog } from '../src/core/audit.js';

const client = keenableClient();
const audit = new AuditLog();
const call = guardedCall({ tools: webTools(client, { privateWords: ['Mark Dalton', 'Mark', 'Thor'] }), ctx: {} }, audit);
const steps = [];
async function step(label, tool, args) {
  const t0 = performance.now();
  let out;
  try { out = await call(tool, args); } catch (e) { out = { error: String(e.message || e) }; }
  const ms = Math.round(performance.now() - t0);
  steps.push({ label, tool, args, ms, blocked: !!out.blocked, why: out.why, results: (out.results || []).map((r) => ({ url: r.url, title: r.title, chars: (r.content || r.snippet || '').length, withheld: !!r.withheld, error: r.error })), error: out.error });
  console.log(`${label}: ${out.blocked ? 'BLOCKED (' + out.why + ')' : out.error ? 'error ' + out.error : (out.results || []).length + ' result(s)'} in ${ms} ms`);
  return out;
}

// The pet shop's new case: a customer says a new bed smells. The agent may check the general fact, never the customer.
await step('a query with the customer name (must be blocked, nothing sent)', 'web_search', { query: 'Mark Dalton bed smells refund' });
const s = await step('the general fact', 'web_search', { query: 'new memory foam dog bed chemical smell how long airing out' });
const first = s.results?.find((r) => r.url?.startsWith('https://'));
if (first) await step('read the top page', 'read_page', { url: first.url });
await step('an http page (must be blocked)', 'read_page', { url: 'http://example.org/' });

const report = { at: new Date().toISOString(), mode: client.mode, endpoint: client.mode === 'keyless' ? 'POST /v1/search/public, /v1/fetch/public' : 'POST /v1/search, /v1/fetch', steps, audit: audit.entries.map((e) => ({ kind: e.kind, tool: e.data.tool || e.data.what, rule: e.data.rule, partner: e.data.partner })) };
writeFileSync(new URL('../bench/keenable_results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
const real = steps.filter((x) => !x.blocked && !x.error && x.results.length).length;
console.log(`${real} real Keenable call(s) answered, ${steps.filter((x) => x.blocked).length} blocked by the guards before leaving. bench/keenable_results.json written.`);
if (!real) process.exitCode = 1;
