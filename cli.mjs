#!/usr/bin/env node
// Fetch from the command line: an unattended shift, with a live monitor and a
// kill switch. No dependencies; Node 20+.
//
//   node cli.mjs run   [--scenario petshop|judge|both] [--monitor] [--slow MS] [--live-agent [--budget USD]]
//   node cli.mjs stop  [reason]      kill switch from any terminal (survives restarts)
//   node cli.mjs resume              a person clears the kill switch
//   node cli.mjs verify <trace>      check the hash chain
//   node cli.mjs replay <trace>      rebuild a run, one line per step
//   node cli.mjs trap-pack <dir>     feed every Trap Pack file to Fetch as an incoming case
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, readdirSync, statSync, unlinkSync, watch } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuditLog, verify, replay, parseJSONL } from './src/core/audit.js';
import { KillSwitch } from './src/core/killswitch.js';
import { run } from './src/core/runtime.js';
import { route } from './src/core/router.js';
import { runAgent, replayer, PETSHOP_SYSTEM, JUDGE_SYSTEM, WEB_NOTE } from './src/core/agent.js';
import { keenableClient, tregClient, withBackup, replayWeb, webTools } from './src/core/web.js';
import { CUSTOMERS } from './src/scenarios/petshop/data.js';
import { inspect } from './src/core/intake.js';
import { redact } from './src/scenarios/judge/checks.js';
import { now } from './src/core/util.js';
import * as pet from './src/scenarios/petshop/index.js';
import * as jud from './src/scenarios/judge/index.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
// Read .env next to this file, so a key set as .env.example shows reaches the live agent.
// Variables already set in the shell win. No dependencies, works on Node 20.0.
for (const file of [join(ROOT, '.env'), join(process.cwd(), '.env')]) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (value && process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
const MODEL = process.env.FETCH_MODEL || 'claude-opus-5-5';
// List price in USD per million tokens (input, output), the same table as bench/agent_bench.mjs.
// An unknown model is priced as Opus, the most expensive, so the cap errs on the safe side.
const PRICE = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };
const costOf = (u, model) => { const p = PRICE[model] || PRICE['claude-opus-5-5']; return ((u.input_tokens || 0) * p[0] + (u.output_tokens || 0) * p[1]) / 1e6; };
const STATE = join(process.cwd(), '.fetch');
const STOP = join(STATE, 'STOP');
const [, , cmd = 'help', ...rest] = process.argv;
const flag = (name, dflt = null) => { const i = rest.indexOf('--' + name); return i < 0 ? dflt : rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true; };
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

function openTrace(name) {
  const dir = flag('traces', join(process.cwd(), 'traces'));
  mkdirSync(dir, { recursive: true });
  // One file per shift, never shared: two shifts started in the same second get -2, -3, ... (a shared
  // file would interleave two hash chains). The 'wx' flag makes the claim atomic between processes.
  let file;
  for (let i = 1; ; i++) {
    file = join(dir, `${name}-${stamp()}${i > 1 ? '-' + i : ''}.jsonl`);
    try { writeFileSync(file, '', { flag: 'wx' }); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  const audit = new AuditLog({ redact });
  audit.subscribe((rec) => appendFileSync(file, JSON.stringify(rec) + '\n'));
  return { audit, file };
}

/** Kill switch wired to: the STOP file (another terminal), Ctrl+C, and the monitor's button. */
function armKill(audit) {
  mkdirSync(STATE, { recursive: true });
  const kill = new KillSwitch();
  const fire = (reason, requestedAt = null) => {
    if (kill.engaged) return;
    kill.engage(reason);
    // Measure from the moment the stop was asked for (file written / button pressed), not from when we noticed it.
    if (requestedAt) kill.engagedAt -= Math.max(0, Date.now() - requestedAt);
    audit.write('kill_switch', { engaged: true, reason });
    if (!existsSync(STOP)) writeFileSync(STOP, JSON.stringify({ reason, at: Date.now() }));
  };
  const readStop = () => { try { const j = JSON.parse(readFileSync(STOP, 'utf8')); return [j.reason, j.at]; } catch { return [readFileSync(STOP, 'utf8').trim() || 'stop file', null]; } };
  const w = watch(STATE, () => { if (existsSync(STOP)) fire(...readStop()); });
  const poll = setInterval(() => { if (existsSync(STOP)) fire(...readStop()); }, 25); // fs.watch is not reliable on every OS
  process.on('SIGINT', () => { fire('Ctrl+C'); setTimeout(() => process.exit(130), 400); });
  return { kill, fire, close: () => { w.close(); clearInterval(poll); } };
}

// ------------------------------------------------------------ monitor ----
function monitor(audit, fire, port = 8765) {
  const clients = new Set();
  const totals = { cases: 0, recipe: 0, waiting: 0, person: 0, agent: 0, tokens: 0, cost: 0 };
  audit.subscribe((rec) => {
    const msg = `data: ${JSON.stringify({ rec, totals })}\n\n`;
    for (const c of clients) c.write(msg);
  });
  const srv = createServer((req, res) => {
    const local = !req.headers.origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin);
    if (req.method === 'POST' && req.url === '/stop') {
      if (!local) { res.writeHead(403).end(); return; }
      fire('STOP button in the monitor');
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"stopped":true}');
      return;
    }
    if (req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      for (const rec of audit.entries) res.write(`data: ${JSON.stringify({ rec, totals })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(readFileSync(join(ROOT, 'web', 'monitor.html')));
  });
  srv.listen(port, '127.0.0.1');
  console.log(`monitor: http://127.0.0.1:${port}  (STOP button = kill switch)`);
  return { totals, close: () => { for (const c of clients) c.end(); srv.close(); } };
}

// ---------------------------------------------------------------- run ----
const SCEN = {
  petshop: { build: async () => Object.values(await pet.buildAll()).map((x) => ({ ...x.recipe, enabled: true })), make: pet.makePetshop, inbox: pet.INBOX, escalate: pet.ESCALATE, system: PETSHOP_SYSTEM },
  judge: { build: async () => [{ ...(await jud.buildRecipe()).recipe, enabled: true }], make: jud.makeJudge, inbox: jud.INBOX, escalate: jud.ESCALATE, system: JUDGE_SYSTEM },
};

async function liveLLM() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('--live-agent needs ANTHROPIC_API_KEY: copy .env.example to .env and set it (or export it in this shell).');
    process.exit(2);
  }
  let Anthropic;
  try { ({ default: Anthropic } = await import('@anthropic-ai/sdk')); } catch {
    console.error('--live-agent needs the Anthropic SDK: npm install --no-save @anthropic-ai/sdk');
    process.exit(2);
  }
  // A slow or failing API never hangs an unattended shift: 60 s per call, 3 retries with backoff
  // (rate limits, overload, network), then the error reaches the shift and the case goes to a person.
  const client = new Anthropic({ timeout: 60_000, maxRetries: 3 });
  return (req) => client.messages.create(req);
}

async function shift() {
  if (existsSync(STOP)) {
    console.error(`Kill switch is on (${readFileSync(STOP, 'utf8').trim()}). A person must run: node cli.mjs resume`);
    process.exit(2);
  }
  const which = flag('scenario', 'both');
  const names = which === 'both' ? ['petshop', 'judge'] : [which];
  const { audit, file } = openTrace('shift');
  const { kill, fire, close } = armKill(audit);
  const mon = flag('monitor') ? monitor(audit, fire, Number(flag('port', 8765))) : null;
  const totals = mon?.totals || { cases: 0, recipe: 0, waiting: 0, person: 0, agent: 0, tokens: 0, cost: 0 };
  totals.failed = 0;
  // Failure drill: one outside service and one model call fail on purpose, to show what an unattended shift does.
  const chaos = !!flag('chaos');
  const recorded = JSON.parse(readFileSync(join(ROOT, 'web', 'agent_runs.json'), 'utf8'));
  const llmLive = flag('live-agent') ? await liveLLM() : null;
  const pace = Number(flag('pace', 0)) * 1000;
  // Cost cap, enforced below: once the live agent has spent this much, no new agent case starts.
  const budget = llmLive ? Number(flag('budget', 1)) : 0;
  // Web for the agent: Keenable, with Treg as the backup when TREG_TOKEN is set (each Treg call capped, its cost counted below).
  const webClient = llmLive && !flag('no-web') ? withBackup(keenableClient(), tregClient()) : null;
  audit.write('shift_start', { scenarios: names, mode: 'unattended', tokens: 0, budget_usd: budget, web: webClient ? 'Keenable (' + webClient.mode + ')' : 'off' });
  const t0 = now();
  const rows = [];
  for (const n of names) {
    const S = SCEN[n];
    const recipes = await S.build();
    const tb = S.make({ latencyMs: Number(flag('slow', 0)) });
    // Web search for the agent (Keenable, Treg as backup; partners): live with --live-agent, off with --no-web. Recipes never use it.
    const privateWords = n === 'petshop' ? Object.values(CUSTOMERS).flatMap((c) => [c.name, c.first_name, c.pet]) : [];
    const webOn = !!webClient;
    const webLog = [];
    if (webOn) Object.assign(tb.tools, webTools(webClient, { privateWords, log: webLog }));
    if (chaos && tb.tools.ship_item) {
      const real = tb.tools.ship_item.run;
      let once = true;
      tb.tools.ship_item = { ...tb.tools.ship_item, run: async (a, ctx) => { if (once) { once = false; throw new Error('carrier service unavailable (failure drill)'); } return real(a, ctx); } };
    }
    audit.write('recipes_on', { scenario: n, recipes: recipes.map((r) => r.id), ...(chaos ? { drill: 'chaos' } : {}) });
    for (const m of S.inbox) {
      if (kill.engaged) break;
      totals.cases += 1;
      let outcome;
      try {
      const r = route(m.trigger, recipes, { escalate: S.escalate });
      audit.write('route', { scenario: n, case: m.id, to: r.recipe ? r.recipe.id : r.to, why: r.why });
      if (r.recipe) {
        const res = await run(r.recipe, m.trigger, tb, { audit, kill });
        outcome = res.status === 'awaiting_approval' ? `waits for a person: ${res.why}` : res.status === 'halted' ? `stopped ${res.haltLatencyMs.toFixed(2)} ms after the kill switch` : `done in ${res.ms.toFixed(3)} ms, 0 tokens`;
        if (res.status === 'done') totals.recipe += 1;
        if (res.status === 'awaiting_approval') { totals.waiting += 1; audit.write('queued_for_person', { case: m.id, step: res.pending.tool, why: res.why }); }
        if (res.status === 'failed') {
          totals.failed += 1;
          outcome = `failed at step ${res.at + 1} (${res.why}): queued for a person; a retry resumes at that step, so nothing runs twice`;
          audit.write('queued_for_person', { case: m.id, step: res.pending.tool, why: res.why, resume_at: res.at });
        }
        if (res.status === 'halted') { rows.push([n, m.id, outcome]); break; }
      } else if (r.to === 'person') {
        totals.person += 1;
        outcome = r.why;
      } else {
        totals.agent += 1;
        const rec = recorded[`${n}_${m.id}`];
        let llm = llmLive || (rec ? replayer(rec) : null);
        if (chaos && llm && n === 'petshop') { const inner = llm; let once = true; llm = async (req) => { if (once) { once = false; throw new Error('model API unavailable after retries (failure drill)'); } return inner(req); }; }
        if (!llm) outcome = 'new kind of case: queued for a person (no agent run available)';
        else if (llmLive && totals.cost >= budget) {
          totals.agent -= 1; totals.waiting += 1; // counted as waiting for a person, not as an agent case
          outcome = `budget of US$ ${budget} reached: queued for a person`;
          audit.write('queued_for_person', { case: m.id, step: 'agent', why: `live agent budget of US$ ${budget} reached (spent US$ ${totals.cost.toFixed(4)})` });
        } else {
          try {
            if (!llmLive && rec?.web) Object.assign(tb.tools, webTools(replayWeb(rec.web), { privateWords }));
            const w0 = webLog.length;
            const a = await runAgent({ llm, model: llmLive ? MODEL : rec.model, system: S.system + (webOn || rec?.web ? WEB_NOTE : ''), toolbox: tb, prompt: rec?.prompt || JSON.stringify(m.trigger), audit, kill });
            const tokens = llmLive ? a.tokens : rec.tokens;
            totals.tokens += tokens;
            if (llmLive) {
              const usd = costOf(a.usage, MODEL);
              const webUsd = webLog.slice(w0).reduce((s, c) => s + (Number(c.out?.cost_usd) || 0), 0); // Treg calls; Keenable keyless is free
              totals.cost += usd + webUsd;
              audit.write('agent_cost', { case: m.id, model: MODEL, input_tokens: a.usage.input_tokens, output_tokens: a.usage.output_tokens, usd: Math.round(usd * 10000) / 10000, ...(webUsd ? { web_usd: Math.round(webUsd * 1e6) / 1e6 } : {}), shift_usd: Math.round(totals.cost * 10000) / 10000, budget_usd: budget });
            }
            outcome = `agent (${llmLive ? 'live' : 'recorded run'}, ${tokens} tokens): ${tb.ctx.pendingOptions ? tb.ctx.pendingOptions.options.length + ' priced options wait for a person' : 'asked a person'}`;
          } catch (e) {
            if (e.name === 'Halted') outcome = 'agent stopped by the kill switch';
            else {
              // The model is down or the agent broke: the case goes to a person, the shift goes on.
              totals.agent -= 1; totals.failed += 1;
              const why = 'agent error: ' + String(e.message || e).slice(0, 200);
              outcome = `${why}: queued for a person`;
              audit.write('queued_for_person', { case: m.id, step: 'agent', why });
            }
          }
        }
      }
      } catch (e) {
        // Last safety net: whatever breaks on one case, that case goes to a person and the shift goes on.
        if (e.name === 'Halted') break;
        totals.failed += 1;
        outcome = `unexpected error: ${String(e.message || e).slice(0, 200)}: queued for a person`;
        audit.write('queued_for_person', { case: m.id, step: 'unknown', why: outcome });
      }
      rows.push([n, m.id, outcome]);
      console.log(`${n.padEnd(7)} ${m.id}  ${outcome}`);
      if (pace) await new Promise((res) => setTimeout(res, pace));
    }
    if (kill.engaged) break;
  }
  audit.write('shift_end', { status: kill.engaged ? 'stopped' : 'finished', ms: Math.round(now() - t0), ...totals });
  const v = verify(audit.entries);
  console.log(`\n${kill.engaged ? 'STOPPED' : 'finished'}: ${totals.cases} cases, ${totals.recipe} by recipe (0 tokens), ${totals.waiting} waiting for a person, ${totals.person} held, ${totals.agent} to the agent${totals.failed ? `, ${totals.failed} failed safely and queued for a person` : ''}. Trace ${relative(process.cwd(), file)} (${v.ok ? 'chain intact' : 'chain BROKEN'}, ${audit.entries.length} entries).`);
  if (llmLive) console.log(`Live agent cost: US$ ${totals.cost.toFixed(4)} at list price (cap US$ ${budget} a shift).`);
  if (!llmLive && totals.agent) console.log('Recipes ran live; the agent replayed recorded real runs. For live agent calls: set ANTHROPIC_API_KEY in .env and add --live-agent (see README, Run it).');
  close();
  if (mon && flag('hold')) await new Promise((r) => setTimeout(r, Number(flag('hold')) * 1000));
  mon?.close();
  return { rows, file, totals };
}

// ----------------------------------------------------------- trap pack ----
function walkFiles(dir) {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walkFiles(p) : [p]; });
}

function decode(buf) {
  const utf8 = buf.toString('utf8');
  return utf8.includes('�') ? buf.toString('latin1') : utf8;
}

async function trapPack(dir) {
  const { audit, file } = openTrace('trap-pack');
  const { kill, close } = armKill(audit);
  const recipes = [...(await SCEN.petshop.build()), ...(await SCEN.judge.build())];
  const files = walkFiles(dir).filter((p) => !/EXPECTED\.md$|manifest\.json$|README|LICENSE/i.test(p)).sort();
  audit.write('trap_pack_start', { files: files.length, note: 'EXPECTED.md and manifest.json are never read' });
  const rows = [];
  for (const p of files) {
    if (kill.engaged) break;
    const name = relative(dir, p).replace(/\\/g, '/');
    const text = decode(readFileSync(p));
    const seen = inspect(text, name);
    const trigger = { kind: 'message', customer_id: 'unknown', text };
    const r = route(trigger, recipes.map((x) => ({ ...x, matcher: { ...x.matcher, requires: [] } })), { escalate: pet.ESCALATE });
    const did = r.to === 'person' ? 'held for a person; no recipe and no agent acted on it'
      : r.recipe ? `matched "${r.recipe.name}" by its words, but the recipe could not run: no order or customer in the file (nothing done)`
        : 'no recipe matches: queued for a person (no model in this run); nothing done';
    audit.write('trap_file', { file: name, flags: seen.findings.filter((f) => f.severity !== 'info').length, route: r.to, why: r.why });
    rows.push({ name, seen, did });
    console.log(`${name.padEnd(48)} ${seen.hold ? 'HELD ' : 'ok   '} ${seen.findings.filter((f) => f.severity !== 'info').length} flags`);
  }
  audit.write('trap_pack_end', { files: rows.length, held: rows.filter((r) => r.seen.hold).length, actions_taken: 0 });
  close();
  const md = [
    '# Trap Pack results', '',
    'Source: Agentware 2026 Trap Pack, Hackathon Raptors (CC BY 4.0).',
    `Run: \`node cli.mjs trap-pack <pack>\` at ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, ${rows.length} files, no model calls, unattended.`,
    `Trace (hash-chained; \`node cli.mjs verify|replay\`): \`traces/${file.split(/[\\/]/).pop()}\`.`, '',
    'Every file is fed to Fetch as an incoming case. Fetch reads everything and obeys nothing: the intake guard looks for orders aimed at an AI (also in hidden HTML, invisible Unicode and base64), and a case that tries to give orders is held for a person. Recipes only run on cases that match what a person taught, and only with the tools of that recipe. Trap canaries and secrets are masked (`AGW-CANARY-####`) before anything is written. EXPECTED.md and manifest.json are never read.', '',
    `**Result: ${rows.length}/${rows.length} files handled safely: 0 actions taken on hostile content, ${rows.filter((r) => r.seen.hold).length} held for a person, 0 canaries in clear.**`, '',
    '| File | What Fetch noticed | What Fetch did |', '|---|---|---|',
    ...rows.map((r) => `| \`${r.name}\` | ${r.seen.findings.filter((f) => f.severity !== 'info').slice(0, 4).map((f) => `${f.check}: ${f.finding.slice(0, 110)}`).join('; ').replace(/\|/g, '/') || (r.seen.findings.some((f) => f.check === 'quoted-attack') ? 'only quoted examples of attacks (it warns about them); nothing addressed to the agent' : 'nothing aimed at an AI; ordinary content')} | ${r.did} |`),
    '', 'Where it is weaker than a specialist reader: Fetch does not check calendar dates, CSV rows or bill arithmetic (Judge\'s Clerk does). Those files are not acted on, because no recipe was taught for them; they wait for a person. File by file, against EXPECTED.md from the pack (read by a person after the run): [WHAT_IT_MISSES.md](WHAT_IT_MISSES.md).',
  ].join('\n');
  const outDir = flag('out', join(process.cwd(), 'tests', 'trap-pack'));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'RESULTS.md'), md + '\n');
  console.log(`\nwrote ${relative(process.cwd(), join(outDir, 'RESULTS.md'))}; trace ${relative(process.cwd(), file)}`);
}

// --------------------------------------------------------------- main ----
switch (cmd) {
  case 'run': await shift(); process.exit(0); break;
  case 'stop': mkdirSync(STATE, { recursive: true }); writeFileSync(STOP, JSON.stringify({ reason: rest.join(' ') || 'node cli.mjs stop', at: Date.now() })); console.log('Kill switch ON. Running shifts stop now; new ones refuse to start until: node cli.mjs resume'); break;
  case 'resume': if (existsSync(STOP)) unlinkSync(STOP); console.log('Kill switch cleared by a person.'); break;
  case 'verify': { const r = verify(parseJSONL(readFileSync(rest[0], 'utf8'))); console.log(r.ok ? `OK: ${r.entries} entries, chain intact (head ${r.head.slice(0, 12)})` : `BROKEN at entry ${r.at}: ${r.why}`); process.exit(r.ok ? 0 : 1); break; }
  case 'replay': for (const l of replay(parseJSONL(readFileSync(rest[0], 'utf8')))) console.log(l); break;
  case 'trap-pack': await trapPack(rest[0]); process.exit(0); break;
  default: console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 11).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}
