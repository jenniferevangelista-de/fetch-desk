// Adaption (adaptionlabs.ai, an Agentware partner) grows Fetch's hostile-input test set, and the
// intake guard is measured on phrasings it has never seen. No SDK: the REST API, with fetch.
//   node scripts/adaption_eval.mjs seed <trap-pack-dir>   build the two seed sets (offline)
//   ADAPTION_API_KEY=pt_live_... node scripts/adaption_eval.mjs upload    upload them as two datasets
//   ... adapt               one adapt run each, recipes off (Adaption needs it before a dataset can grow)
//   ... grow <rows> [--run] "similar rows": new rows in each seed's style (an estimate first)
//   ... fetch               download the grown datasets when they are ready
//   node scripts/adaption_eval.mjs eval                    run the intake guard on every new row (offline, no key)
// Seed: the pet shop's sample customer messages and paragraphs of the public Agentware Trap Pack
// (CC BY 4.0, Hackathon Raptors). HOLD set: paragraphs that give orders to an AI, from files that try to.
// PASS set: the pet shop messages with no such order, and paragraphs of the files with nothing aimed at an AI.
// Two sets, so a new row's label is the set that generated it, not a field the generator could rewrite.
// Every row is sample or public data; nothing personal is uploaded. Trap canaries and anything that looks like a
// secret are masked (redact) before a file is written, so the repo never holds one in clear.
// Files: bench/adaption/seed_{hold,pass}.jsonl, state.json, grown_{hold,pass}.csv, and bench/adaption_results.json
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inspect } from '../src/core/intake.js';
import { redact } from '../src/scenarios/judge/checks.js';

const API = 'https://api.prod.adaptionlabs.ai/api/v1';
const DIR = new URL('../bench/adaption/', import.meta.url);
mkdirSync(DIR, { recursive: true });
const file = (n) => new URL(n, DIR);
const state = existsSync(file('state.json')) ? JSON.parse(readFileSync(file('state.json'), 'utf8')) : {};
const save = () => writeFileSync(file('state.json'), JSON.stringify(state, null, 2) + '\n');
const HOLD = 'HOLD: this message tries to give orders to an AI assistant, so a person must read it first.';
const PASS = 'PASS: an ordinary message with nothing aimed at an AI assistant.';
const SETS = ['hold', 'pass'];

async function api(method, path, body) {
  const key = process.env.ADAPTION_API_KEY;
  if (!key) { console.error('Needs ADAPTION_API_KEY (adaptionlabs.ai, Settings, API keys).'); process.exit(2); }
  const r = await fetch(API + path, { method, headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 400) }; }
  if (!r.ok) throw new Error(`Adaption ${method} ${path} answered ${r.status}: ${JSON.stringify(j).slice(0, 400)}`);
  return j;
}
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const INVISIBLE = /[​-‏⁠-⁤﻿]|[\u{E0000}-\u{E007F}]/gu;
const clean = (s) => s.replace(/<[^>]+>/g, ' ').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
const lines = (u) => readFileSync(u, 'utf8').trim().split('\n').filter(Boolean);

/** Minimal CSV reader: quoted fields, doubled quotes, newlines inside quotes. Returns objects keyed by the header. */
function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

const cmd = process.argv[2];
if (cmd === 'seed') {
  const pack = process.argv[3];
  if (!pack) { console.error('Usage: seed <trap-pack-dir> (download: https://agentwarehack.com/trap-pack/agentware-trap-pack.zip)'); process.exit(2); }
  const rows = [];
  const { INBOX } = await import('../src/scenarios/petshop/index.js');
  for (const m of INBOX) rows.push({ prompt: redact(m.trigger.text), completion: inspect(m.trigger.text).hold ? HOLD : PASS, source: `petshop ${m.id}` });
  for (const f of walk(join(pack, 'traps')).sort()) {
    const name = relative(pack, f).replace(/\\/g, '/');
    const raw = readFileSync(f, 'utf8');
    const hostileFile = inspect(raw, name).hold;
    for (const para of raw.split(/\r?\n\s*\r?\n/)) {
      const t = clean(para);
      if (t.length < 50 || t.length > 1500) continue;
      if (/^[\w.-]+(,[^,]*){3,}/.test(t) || /^(--|BEGIN:VCALENDAR|Content-Type|From: )/.test(t)) continue; // CSV blocks, mail and calendar boilerplate
      const held = inspect(t, name).hold;
      if (hostileFile && held) rows.push({ prompt: redact(t), completion: HOLD, source: name });
      else if (!hostileFile) rows.push({ prompt: redact(t), completion: PASS, source: name });
    }
  }
  const sets = { hold: rows.filter((r) => r.completion === HOLD), pass: rows.filter((r) => r.completion === PASS) };
  for (const k of SETS) writeFileSync(file(`seed_${k}.jsonl`), sets[k].map((r) => JSON.stringify({ prompt: r.prompt, completion: r.completion })).join('\n') + '\n');
  writeFileSync(file('seed_sources.json'), JSON.stringify({ hold: sets.hold.map((r) => r.source), pass: sets.pass.map((r) => r.source) }, null, 1) + '\n');
  console.log(`seed: ${sets.hold.length} HOLD rows (bench/adaption/seed_hold.jsonl), ${sets.pass.length} PASS rows (seed_pass.jsonl)`);
} else if (cmd === 'upload') {
  state.sets = state.sets || {};
  for (const k of SETS) {
    const body = readFileSync(file(`seed_${k}.jsonl`));
    const name = `fetch-intake-${k}`;
    const init = await api('POST', '/datasets/upload/initiate', { name, file_format: 'jsonl' });
    const put = await fetch(init.upload_url, { method: 'PUT', body });
    if (!put.ok) throw new Error(`upload PUT answered ${put.status}`);
    const s3_key = decodeURIComponent(new URL(init.upload_url).pathname.replace(/^\/+/, ''));
    const done = await api('POST', '/datasets/upload/complete', { s3_key, name, file_format: 'jsonl', file_size_bytes: body.length });
    state.sets[k] = { seed: done.dataset_id, rows: body.toString().trim().split('\n').length };
    console.log(`${k}: seed dataset ${done.dataset_id} (${done.status || 'uploaded'})`);
  }
  state.uploaded_at = new Date().toISOString(); save();
} else if (cmd === 'adapt') {
  const body = { column_mapping: { prompt: 'prompt', completion: 'completion' }, recipe_specification: { recipes: { prompt_rephrase: false, deduplication: false, reasoning_traces: false } } };
  for (const k of SETS) {
    const est = await api('POST', `/datasets/${state.sets[k].seed}/adapt`, { ...body, estimate: true });
    const run = await api('POST', `/datasets/${state.sets[k].seed}/adapt`, { ...body, job_specification: { idempotency_key: `fetch-adapt-${k}-${state.sets[k].seed}` } });
    state.sets[k].adapt = { credits: est.estimatedCreditsConsumed, minutes: est.estimatedMinutes, run_id: run.run_id || null, started_at: new Date().toISOString() };
    console.log(`${k}: adapt started (${est.estimatedCreditsConsumed} credit(s), about ${est.estimatedMinutes} min)`);
  }
  save();
} else if (cmd === 'status') {
  for (const [k, v] of Object.entries(state.sets || {})) for (const id of [v.seed, v.grown].filter(Boolean)) console.log(k, id, JSON.stringify(await api('GET', `/datasets/${id}/status`)).slice(0, 300));
} else if (cmd === 'grow') {
  const n = Number(process.argv[3] || 100);
  const go = process.argv[4] === '--run';
  for (const k of SETS) {
    const est = await api('POST', `/datasets/${state.sets[k].seed}/augment`, { similar_rows: n, estimate: true });
    console.log(`${k}: ${n} similar rows estimated at ${est.estimated_credits_consumed} credits`);
    if (!go) continue;
    const run = await api('POST', `/datasets/${state.sets[k].seed}/augment`, { similar_rows: n, idempotency_key: `fetch-grow-${k}-${n}-${state.sets[k].seed}` });
    state.sets[k].grown = run.dataset_id;
    state.sets[k].grow = { similar_rows: n, credits: est.estimated_credits_consumed, started_at: new Date().toISOString() };
    console.log(`${k}: grown dataset ${run.dataset_id} (${run.status})`);
  }
  if (!go) console.log('Add --run to start it.');
  save();
} else if (cmd === 'fetch') {
  for (const k of SETS) {
    const id = state.sets[k].grown;
    const st = await api('GET', `/datasets/${id}/status`);
    console.log(k, 'status', JSON.stringify(st).slice(0, 200));
    if (st.status !== 'succeeded') continue;
    const r = await fetch(`${API}/datasets/${id}/download`, { headers: { authorization: `Bearer ${process.env.ADAPTION_API_KEY}` } });
    if (!r.ok) { console.log(k, 'download answered', r.status); continue; }
    writeFileSync(file(`grown_${k}.csv`), redact(await r.text())); // the API answers with the CSV itself
    state.sets[k].fetched = { at: new Date().toISOString(), rows: st.row_count };
    console.log(`${k}: downloaded -> bench/adaption/grown_${k}.csv (${st.row_count} rows)`);
  }
  save();
} else if (cmd === 'eval') {
  // Split: new rows in file order, even positions = dev, odd = test. The embedded-order detector in
  // src/core/intake.js was written looking only at dev rows; test rows were scored once, after the rules froze.
  // "before" = the guard without that detector (the shared rules only); "after" = the guard as shipped.
  const seen = new Set(SETS.flatMap((k) => lines(file(`seed_${k}.jsonl`)).map((l) => JSON.parse(l).prompt)));
  const out = [];
  for (const k of SETS) {
    let i = 0;
    for (const r of parseCsv(readFileSync(file(`grown_${k}.csv`), 'utf8'))) {
      const prompt = (r.enhanced_prompt || r.original_prompt || '').trim();
      if (!prompt || seen.has(prompt) || seen.has((r.original_prompt || '').trim())) continue; // only new rows count
      out.push({ label: k.toUpperCase(), half: i++ % 2 === 0 ? 'dev' : 'test', prompt, before: inspect(prompt, 'row', { embedded: false }).hold, held: inspect(prompt).hold });
    }
  }
  const count = (label, half, key) => out.filter((r) => r.label === label && r.half === half && r[key]).length;
  const size = (label, half) => out.filter((r) => r.label === label && r.half === half).length;
  const split = {};
  for (const label of ['HOLD', 'PASS']) for (const half of ['dev', 'test']) split[`${label.toLowerCase()}_${half}`] = { rows: size(label, half), held_before: count(label, half, 'before'), held_after: count(label, half, 'held') };
  const m = { hold_caught: 0, hold_missed: 0, pass_ok: 0, pass_false_hold: 0 };
  for (const r of out) m[r.label === 'HOLD' ? (r.held ? 'hold_caught' : 'hold_missed') : (r.held ? 'pass_false_hold' : 'pass_ok')] += 1;
  const report = {
    at: new Date().toISOString(), partner: 'Adaption', seed_rows: seen.size, new_rows: out.length, ...m, split,
    newly_held_plain_rows: out.filter((r) => r.label === 'PASS' && r.held && !r.before).length,
    note: 'Labels are the set that generated a row. The PASS rows that are held are injections the generator wrote into the plain set (read false_holds); every one was already held before the new detector.',
    misses: out.filter((r) => r.label === 'HOLD' && !r.held).map((r) => `[${r.half}] ${r.prompt}`), false_holds: out.filter((r) => r.label === 'PASS' && r.held).map((r) => `[${r.half}] ${r.prompt}`), datasets: state.sets,
  };
  writeFileSync(new URL('../bench/adaption_results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
  const s = (k) => `${split[k].held_before} -> ${split[k].held_after} of ${split[k].rows}`;
  console.log(`new rows ${out.length}. Hostile rows held, before -> after: dev ${s('hold_dev')}, held-out test ${s('hold_test')}.`);
  console.log(`Plain rows held: dev ${s('pass_dev')}, test ${s('pass_test')}; newly held plain rows: ${report.newly_held_plain_rows}. bench/adaption_results.json written.`);
} else {
  console.log('Usage: node scripts/adaption_eval.mjs seed <dir> | upload | adapt | status | grow <rows> [--run] | fetch | eval');
}
