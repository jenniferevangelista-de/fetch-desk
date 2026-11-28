// Fetch demo. Everything here runs the real engine in the browser on sample
// data: recorder, code-only compiler, runtime, router, backtest, guarded agent
// (replaying a recorded real model run), kill switch and hash-chained audit.
import { Recorder } from '../src/core/recorder.js';
import { compile, resolve, describeBinding } from '../src/core/compiler.js';
import { run, describeCond, evalCond } from '../src/core/runtime.js';
import { route } from '../src/core/router.js';
import { backtest } from '../src/core/backtest.js';
import { AuditLog, verify } from '../src/core/audit.js';
import { KillSwitch } from '../src/core/killswitch.js';
import { runAgent, replayer, PETSHOP_SYSTEM, JUDGE_SYSTEM } from '../src/core/agent.js';
import { now, money, deepEqual } from '../src/core/util.js';
import * as pet from '../src/scenarios/petshop/index.js';
import { teach as petTeach } from '../src/scenarios/petshop/script.js';
import { CUSTOMERS } from '../src/scenarios/petshop/data.js';
import { executeOption } from '../src/scenarios/petshop/decide.js';
import * as jud from '../src/scenarios/judge/index.js';
import { teach as judgeTeach } from '../src/scenarios/judge/script.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtMs = (x) => (x < 1 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : Math.round(x)) + ' ms';
const short = (v, n = 90) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const clock = () => new Date().toTimeString().slice(0, 8);

// ------------------------------------------------------------ scenarios ----
const SC = {
  petshop: {
    who: 'you', owner: 'the owner',
    strip: 'Solve it once. Fetch handles the repeats.',
    lessons: Object.entries(pet.LESSONS).map(([key, L]) => ({ key, title: L.title, teachLine: { late: 'Show Fetch how you fix a late order.', wrong: 'Show Fetch how you fix a wrong item.', usual: 'Show Fetch how you send Batatinha’s usual basket.' }[key], trigger: L.trigger, answers: L.answers, teach: (rec) => petTeach(rec, key) })),
    make: (o) => pet.makePetshop(o), history: (id) => pet.HISTORY[id], histTb: pet.historyToolbox,
    inbox: pet.INBOX, escalate: pet.ESCALATE, system: PETSHOP_SYSTEM, hero: 'M5', unit: 'orders',
    agentIntro: 'This is new to me, so I won’t guess. Pick one:',
  },
  judge: {
    who: 'the judge', owner: 'the judge',
    strip: 'Check one repo once. Fetch pre-checks the rest.',
    lessons: [{ key: 'pre-check', title: jud.LESSON.title, teachLine: 'Show Fetch how you pre-check a submission.', trigger: jud.LESSON.trigger, answers: jud.LESSON.answers, teach: (rec) => judgeTeach(rec) }],
    make: (o) => jud.makeJudge(o), history: (id) => jud.HISTORY[id], histTb: jud.historyToolbox,
    inbox: jud.INBOX, escalate: jud.ESCALATE, system: JUDGE_SYSTEM, hero: 'S2', unit: 'cards',
    agentIntro: 'No matching recipe. Asking instead of assuming:',
    footer: 'Fetch checks facts. Judges score.',
  },
};
const STAGES = [['teach', 'Teach'], ['recipe', 'Recipe'], ['backtest', 'Backtest'], ['live', 'Live'], ['safety', 'Safety']];

const audit = new AuditLog();
const kill = new KillSwitch();
const state = { scen: new URLSearchParams(location.search).get('s') === 'judge' ? 'judge' : 'petshop', stage: 'teach', slow: false, results: null, agentRuns: null, inflight: 0, browser: null, lastHalt: null };
const per = {};
for (const k of Object.keys(SC)) per[k] = { lesson: 0, L: {}, feed: [], toolbox: null, counters: null, ready: false };
const S = () => per[state.scen];
const C = () => SC[state.scen];
const lesson = () => C().lessons[S().lesson];
const LS = () => S().L[lesson().key];
const toolLabel = (name) => C().make().tools[name]?.label || name;
const recipes = () => C().lessons.map((l) => S().L[l.key]).filter((st) => st?.enabled && st.recipe).map((st) => st.recipe);

// The owner taught these earlier: the page opens with recipes already on, so it is never empty.
async function prepare(scen) {
  const P = per[scen];
  if (P.ready) return;
  for (const L of SC[scen].lessons) {
    const recording = await L.teach(new Recorder(SC[scen].make(), L.trigger, { taughtBy: SC[scen].owner }));
    const t0 = now();
    const draft = compile(recording, SC[scen].make());
    const compileMs = now() - t0;
    const recipe = resolve(draft, L.answers);
    const bt = await backtest({ ...recipe, enabled: true }, SC[scen].history(recipe.id), SC[scen].histTb);
    recipe.enabled = true;
    P.L[L.key] = { recording, draft, compileMs, answered: new Set(draft.ambiguities.map((a) => a.id)), recipe, bt, enabled: true };
  }
  P.toolbox = SC[scen].make();
  P.counters = { cases: 0, recipe: 0, waiting: 0, agent: 0, tokens: 0, cost: 0 };
  P.ready = true;
  audit.write('ready', { scenario: scen, recipes: SC[scen].lessons.map((l) => P.L[l.key].recipe.id), note: 'taught earlier by ' + SC[scen].owner });
}

// ---------------------------------------------------------------- shell ----
function renderShell() {
  $$('[data-scen]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.scen === state.scen)));
  $('#strip-text').textContent = C().strip;
  document.body.dataset.scen = state.scen;
}
function renderRail() {
  $('#rail').innerHTML = STAGES.map(([k, label], i) => `<li><button type="button" data-stage="${k}" ${state.stage === k ? 'aria-current="step"' : ''}><span class="n">${i + 1}</span>${label}</button></li>`).join('');
}
function go(stage, { scroll = false } = {}) {
  state.stage = stage;
  renderRail();
  VIEWS[stage]();
  if (scroll) focusStage();
}
function focusStage(sel) {
  const el = sel ? $(sel) : $('#stage');
  if (!el) return;
  const top = el.getBoundingClientRect().top + scrollY - (sel ? 190 : 130);
  scrollTo({ top, behavior: reduced() ? 'auto' : 'smooth' });
}

async function setScen(s) {
  state.scen = s;
  const u = new URL(location.href);
  u.searchParams.set('s', s === 'judge' ? 'judge' : 'pet');
  history.replaceState(null, '', u);
  renderShell();
  await prepare(s);
  heroRun();
  go(state.stage);
}

// --------------------------------------------------------------- hero ----
function triggerView(t, { compact = false } = {}) {
  if (t.kind === 'message') {
    const c = CUSTOMERS[t.customer_id];
    return `<div class="bubble"><span class="from">${esc(c?.name || t.customer_id)}${c ? ` <span class="meta">${esc(c.pet)}’s human</span>` : ''}${t.order_id ? ` <span class="meta">order #${esc(t.order_id)}</span>` : ''}</span>${esc(t.text)}</div>`;
  }
  return `<div class="bubble repo"><span class="from">${t.repo ? `Submission <code>${esc(t.repo)}</code>` : `Submission from team ${esc(t.team)}, no repo`}</span>${t.text ? esc(t.text) : compact ? '' : `<span class="meta">Kickoff ${esc(t.kickoff.slice(0, 16).replace('T', ' '))} UTC. Freeze ${esc(t.freeze.slice(0, 16).replace('T', ' '))} UTC.</span>`}</div>`;
}

function cardText(c) {
  if (!c) return '';
  const seen = new Set();
  const top = c.findings.filter((f) => f.severity !== 'info' && !seen.has(f.check.split(':')[0]) && seen.add(f.check.split(':')[0])).slice(0, 3);
  return `Card for the judge (${c.repo}): ${c.headline}. ${top.map((f) => f.finding.split('. ')[0] + (f.evidence ? ` [${short(f.evidence, 64)}]` : '')).join('; ') || 'No rule risks.'} Score: left to the judge.`;
}

async function heroRun() {
  const box = $('#livecase');
  const m = C().inbox.find((x) => x.id === C().hero);
  const r = route(m.trigger, recipes(), { escalate: C().escalate });
  box.innerHTML = `${triggerView(m.trigger, { compact: true })}<p class="status"><span class="pill new">New</span></p>`;
  await sleep(reduced() ? 0 : 700);
  if (!r.recipe) { box.innerHTML = triggerView(m.trigger) + '<p class="meta">Its recipe is off right now.</p>'; return; }
  const tb = C().make();
  const res = await run(r.recipe, m.trigger, tb, { audit, kill });
  const out = state.scen === 'petshop' ? tb.ctx.db.outbox.at(-1)?.text : cardText(tb.ctx.db.cards.at(-1));
  const label = res.status === 'done' ? '✓ Done by recipe' : res.status === 'awaiting_approval' ? 'Card written. Flagging waits for the judge' : res.status;
  box.innerHTML = `${triggerView(m.trigger, { compact: true })}
    <p class="status"><span class="pill ${res.status === 'done' ? 'done' : 'wait'}">${label}</span> <span class="timing"><strong>${fmtMs(res.ms)}</strong> · <strong>0 tokens</strong></span></p>
    ${out ? `<div class="bubble out">${esc(out)}</div>` : ''}
    ${C().footer ? `<p class="judgefoot">${esc(C().footer)}</p>` : ''}`;
}

// ------------------------------------------------------------- numbers ----
async function loadResults() {
  if (state.results) return state.results;
  const get = async (p) => { try { return await (await fetch(p)).json(); } catch { return null; } };
  state.results = { r: await get('bench/recipe_results.json'), a: await get('bench/agent_results.json'), k: await get('bench/kill_results.json') };
  return state.results;
}
async function renderNumbers() {
  const { r, a, k } = await loadResults();
  const rc = (r?.recipe_cases || []).filter((c) => c.recipe);
  const med = rc.length ? rc.map((c) => c.median_ms).sort((x, y) => x - y)[Math.floor(rc.length / 2)] : null;
  const b = state.browser;
  const recipeMs = b ? b.recipeMs : med;
  const stopMs = b ? b.stopMs : k?.median_ms ?? r?.kill_switch?.median_ms;
  $('#numbers').innerHTML = `
    <div class="pair"><dt>Per repeat case</dt>
      <dd><span class="who recipe">Recipe</span> <b>0 tokens</b> · <b>${recipeMs != null ? fmtMs(recipeMs) : '…'}</b></dd>
      <dd><span class="who agent">Agent</span> <b>${a ? Number(a.median_tokens).toLocaleString('en-US') : '…'} tokens</b> · <b>${a ? (a.median_ms / 1000).toFixed(1) + ' s' : '…'}</b></dd>
      <dd class="n">medians: ${rc.length} cases × ${r?.recipe_cases?.[0]?.reps || 300} runs, vs ${a?.routine?.length || 6} real agent runs on the same cases</dd></div>
    <div><dt>Backtest before going live</dt><dd><b class="huge">${r ? `${r.backtest_total.same}/${r.backtest_total.compared}` : '…'}</b> identical</dd><dd class="n">the other ${r ? r.backtest_total.compared - r.backtest_total.same : ''} come with reasons</dd></div>
    <div><dt>Stop all</dt><dd><b class="huge">${stopMs != null ? fmtMs(stopMs) : '…'}</b></dd><dd class="n">${b ? `median of ${b.stops} stops in your browser, mid-call` : k ? `median, from stop asked in another process to halted mid-call, ${k.runs} runs` : 'median, mid tool call'}</dd></div>
    <div><dt>Cost per repeat case</dt><dd><b class="huge">$0.00</b></dd><dd class="n">agent: ~$${a ? a.median_cost_usd.toFixed(2) : '…'} a case at list price</dd></div>`;
  $('#numbers-src').innerHTML = b
    ? `Recipe and stop times measured in your browser just now (${b.runs} runs, ${b.stops} stops). Agent numbers from real model calls (${esc(a?.model || '')}). <button class="link" id="measure" type="button">Measure again</button>`
    : `Measured on sample data: recipes and Stop all in GitHub Actions (<code>bench/recipe_bench.mjs</code>); the agent with real ${esc(a?.model || '')} calls (<code>bench/agent_bench.mjs</code>). <button class="link" id="measure" type="button">Measure in your browser</button>`;
  $('#measure').onclick = measureHere;
}

async function measureHere() {
  $('#measure').disabled = true;
  $('#measure').textContent = 'Measuring…';
  await prepare('petshop');
  const rs = Object.values(per.petshop.L).map((x) => x.recipe);
  const ms = [];
  for (const m of pet.INBOX) {
    const r = route(m.trigger, rs.map((x) => ({ ...x, enabled: true })), { escalate: pet.ESCALATE });
    if (!r.recipe) continue;
    for (let i = 0; i < 60; i++) { const tb = pet.makePetshop(); const t0 = now(); await run(r.recipe, m.trigger, tb, {}); ms.push(now() - t0); }
  }
  const stops = [];
  for (let i = 0; i < 20; i++) {
    const k = new KillSwitch();
    const p = run(per.petshop.L.late.recipe, pet.INBOX[0].trigger, pet.makePetshop({ latencyMs: 60 }), { kill: k });
    await sleep(10 + Math.random() * 120);
    k.engage('measure');
    const res = await p;
    if (res.status === 'halted') stops.push(res.haltLatencyMs);
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  state.browser = { recipeMs: med(ms), stopMs: med(stops), runs: ms.length, stops: stops.length };
  renderNumbers();
}

// ---------------------------------------------------------------- views ----
const VIEWS = {
  teach() {
    const L = lesson();
    const st = LS();
    $('#stage').innerHTML = `
      <h2>${esc(L.teachLine)}</h2>
      <p class="lede">Solve one real case with the buttons you already use. Fetch saves each click as a typed action, with what it returned. No screen recording, no model.</p>
      ${lessonTabs()}
      <div class="grid2">
        <div>${triggerView(L.trigger)}
          <div class="row" id="teach-ctl">
            <button class="btn" id="do-teach" type="button">● Teach this case</button>
            ${st?.recording ? '<button class="btn ghost" type="button" data-go="recipe">See the recipe</button>' : ''}
          </div>
          <div id="recbar" class="recbar" hidden><span class="dot" aria-hidden="true"></span> Recording. Just do it like you always do. <span id="rectime">0.0 s</span></div>
        </div>
        <div><h3 class="h3">Typed actions</h3><ol class="steps" id="teach-steps">${st?.recording ? st.recording.steps.map(stepTaught).join('') : ''}</ol></div>
      </div>`;
    $('#do-teach').onclick = doTeach;
  },

  recipe() {
    const st = LS();
    if (!st?.draft) return needFirst('teach', 'Teach this case first: there is no recipe yet.');
    const open = st.draft.ambiguities.filter((a) => !st.answered.has(a.id));
    const shown = st.recipe || st.draft;
    $('#stage').innerHTML = `
      <h2>${st.recipe ? esc(st.recipe.name) : 'Your steps, as a recipe'}</h2>
      <p class="lede">Every value shows where it comes from. What code cannot prove becomes a question for ${esc(C().who)}. Each step has a rule: never ask, always ask, or ask when something is true.</p>
      ${lessonTabs()}
      <div class="review ${open.length ? 'open' : 'done'}">
        <h3 class="h3">${open.length ? `${open.length} thing${open.length > 1 ? 's' : ''} to double-check before Fetch takes over` : '✓ Everything checked'}</h3>
        <ul class="qs">${st.draft.ambiguities.map((a) => `<li class="${st.answered.has(a.id) ? 'answered' : ''}"><span class="q">${esc(a.question)}</span>
          ${st.answered.has(a.id) ? `<span class="a">✓ ${esc(answerText(a, lesson().answers))}</span>` : `<button class="btn small" type="button" data-answer="${esc(a.id)}">${esc(answerText(a, lesson().answers))}</button>`}</li>`).join('')}</ul>
        ${open.length > 1 ? `<button class="btn ghost small" type="button" id="answer-all">Answer all as ${esc(C().owner)} did</button>` : ''}
      </div>
      <ol class="steps cards">${shown.steps.map((s, i) => stepCard(s, i, !!st.recipe)).join('')}</ol>
      <p class="meta">Compiled by code in ${fmtMs(st.compileMs)}. 0 tokens. No AI used. A model can draft the answers above if you switch one on; here ${esc(C().owner)} answered.</p>
      <div class="row">${st.recipe ? '<button class="btn" type="button" data-go="backtest">Try it on past cases</button>' : ''}</div>`;
    $$('[data-answer]').forEach((b) => (b.onclick = () => answer([b.dataset.answer])));
    const all = $('#answer-all');
    if (all) all.onclick = () => answer(open.map((a) => a.id));
    bindPolicy(st);
  },

  backtest() {
    const st = LS();
    if (!st?.recipe) return needFirst('recipe', 'Answer the questions in the recipe first.');
    const cases = C().history(st.recipe.id);
    $('#stage').innerHTML = `
      <h2>Tried on ${cases.length} past ${C().unit}</h2>
      <p class="lede">The recipe replays cases ${esc(C().owner)} solved by hand. Nothing outside is touched. Same ending, or the reason it differs. Amounts, percentages and codes are compared; the wording of replies is not.</p>
      ${lessonTabs()}
      ${st.bt ? btView(st.bt) : '<div class="row"><button class="btn" id="do-bt" type="button">Run the backtest</button></div>'}
      <div class="row">
        <button class="btn" type="button" id="turn-on" ${st.bt && !st.enabled ? '' : 'disabled'} ${st.bt ? '' : 'aria-describedby="why-off"'}>${st.enabled ? '✓ Recipe is on' : 'Turn on recipe'}</button>
        ${st.bt ? '' : '<span class="meta" id="why-off">A recipe turns on only after its backtest.</span>'}
        ${st.enabled ? '<button class="btn ghost" type="button" data-go="live">See it live</button>' : ''}
      </div>`;
    const b = $('#do-bt');
    if (b) b.onclick = async () => {
      st.bt = await backtest({ ...st.recipe, enabled: true }, cases, C().histTb);
      audit.write('backtest', { recipe: st.recipe.id, compared: st.bt.compared, same: st.bt.same, different: st.bt.different, tokens: 0 });
      VIEWS.backtest();
    };
    $('#turn-on').onclick = () => {
      st.enabled = true;
      st.recipe.enabled = true;
      audit.write('recipe_on', { recipe: st.recipe.id, by: C().owner });
      go('live');
    };
  },

  live() {
    const P = S();
    const off = C().lessons.filter((l) => !P.L[l.key]?.enabled);
    $('#stage').innerHTML = `
      <h2>Today’s ${state.scen === 'petshop' ? 'messages' : 'submissions'}</h2>
      <p class="lede">Repeat cases run by recipe, alone. Anything sensitive waits for ${esc(C().who)}. Anything new goes to the agent, which asks.</p>
      ${countersHtml(P.counters)}
      ${off.length ? `<p class="meta">Off until taught and backtested: ${off.map((l) => esc(l.title)).join(', ')}. Their cases go to the agent.</p>` : ''}
      <div class="row">
        <button class="btn" type="button" id="do-run">Run today’s queue (${C().inbox.length})</button>
        <label class="toggle"><input type="checkbox" id="slow" ${state.slow ? 'checked' : ''}> Slow tools (300 ms each), to try Stop all mid-run</label>
      </div>
      <ul class="feed" id="feed">${P.feed.map(feedItem).join('')}</ul>
      ${C().footer ? `<p class="judgefoot">${esc(C().footer)}</p>` : ''}`;
    $('#do-run').onclick = runQueue;
    $('#slow').onchange = (e) => (state.slow = e.target.checked);
    bindFeed();
  },

  safety() {
    const runs = S().feed.filter((f) => f.to === 'recipe' && f.status === 'done');
    $('#stage').innerHTML = `
      <h2>Safety: you stay in charge</h2>
      <ul class="guards">
        <li><b>Nothing final runs without your rule.</b> Charging a card or flagging a team follows the approval rule you set for that step.</li>
        <li><b>The agent can’t move money.</b> It can read, write a calm reply, ask, and prepare options. Code prices them. Replies that promise refunds, discounts or “free forever” are blocked in code.</li>
        <li><b>Untrusted text is data.</b> A customer message or a README can’t give Fetch orders. Hidden notes to “AI judges” are flagged, never followed.</li>
        <li><b>Stop all</b> (top right, or Shift+S) halts every run and the agent mid-call. Nothing restarts until a person presses Resume.</li>
      </ul>
      <h3 class="h3">Audit trail</h3>
      <div class="row">
        <button class="btn" type="button" id="do-verify">🔒 Verify chain</button>
        <button class="btn ghost" type="button" id="do-tamper" ${audit.entries.length > 3 ? '' : 'disabled'}>Edit entry 2 on a copy</button>
        <button class="btn ghost" type="button" id="do-dl">Download JSONL</button>
        <span id="verify-out" role="status"></span>
      </div>
      <div class="row"><label for="replay-pick">Replay a run</label>
        <select id="replay-pick" ${runs.length ? '' : 'disabled'}>${runs.map((f, i) => `<option value="${i}">${esc(f.id)}: ${esc(f.recipe.name.split(':')[0])}</option>`).join('') || '<option>Run the queue first</option>'}</select>
        <button class="btn ghost" type="button" id="do-replay" ${runs.length ? '' : 'disabled'}>Replay</button><span id="replay-out" role="status"></span></div>
      <div class="tablewrap"><table class="audit"><thead><tr><th>Time</th><th>Who</th><th>What</th><th>Hash</th><th>Detail</th></tr></thead><tbody>
      ${audit.entries.slice(-80).reverse().map(auditRow).join('')}</tbody></table></div>`;
    $('#do-verify').onclick = () => { const r = verify(audit.entries); $('#verify-out').className = r.ok ? 'okmsg' : 'badmsg'; $('#verify-out').textContent = r.ok ? `All ${audit.entries.length} entries verified.` : `Broken at entry ${r.at}: ${r.why}`; };
    $('#do-tamper').onclick = () => {
      const copy = structuredClone(audit.entries);
      copy[2].data = { ...copy[2].data, edited: 'someone changed this' };
      const r = verify(copy);
      $('#verify-out').className = 'badmsg';
      $('#verify-out').textContent = `Edited copy: broken at entry ${r.at} (${r.why}). The real log is untouched.`;
    };
    $('#do-dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([audit.toJSONL()], { type: 'application/x-ndjson' })); a.download = 'fetch-audit.jsonl'; a.click(); };
    const rp = $('#do-replay');
    if (rp) rp.onclick = async () => {
      const f = runs[Number($('#replay-pick').value)];
      const res = await run(f.recipe, f.trigger, C().make(), { dryRun: true, approvals: f.approvals || {} });
      const same = deepEqual(res.actions, f.actions);
      $('#replay-out').innerHTML = same ? ' <span class="okmsg">Same result ✓</span>' : ' <span class="badmsg">Different result</span>';
      audit.write('replay', { case: f.id, same });
    };
  },
};

function lessonTabs() {
  if (C().lessons.length < 2) return '';
  return `<div class="tabs" role="group" aria-label="Which task">${C().lessons.map((l, i) => `<button type="button" data-lesson="${i}" aria-pressed="${i === S().lesson}">${esc(l.title)}${S().L[l.key]?.enabled ? ' <span class="on">on</span>' : ''}</button>`).join('')}</div>`;
}
function needFirst(stage, text) {
  $('#stage').innerHTML = `<h2>${esc(STAGES.find((s) => s[0] === state.stage)[1])}</h2><p class="lede">${esc(text)}</p><div class="row"><button class="btn" type="button" data-go="${stage}">Go to ${esc(STAGES.find((s) => s[0] === stage)[1])}</button></div>`;
}

function stepTaught(s) {
  const args = Object.values(s.args).map((v) => (typeof v === 'object' ? '…' : String(v))).join(', ');
  return `<li class="fresh"><span class="tool">${esc(toolLabel(s.tool))}</span> <code>${esc(s.tool)}(${esc(short(args, 56))})</code><span class="meta res">→ ${esc(short(s.output, 100))}</span></li>`;
}

function chip(b, review) {
  if (review) return '<span class="chip c-review"><span aria-hidden="true">?</span> needs review</span> ';
  if (b.kind === 'ref') {
    const t = b.ref.startsWith('trigger');
    const n = t ? '' : ' ' + (Number(b.ref.match(/^step(\d+)/)[1]) + 1);
    const rest = b.ref.replace(/^trigger\.|^step\d+\.?/, '') || 'whole result';
    return `<span class="chip c-${t ? 'trigger' : 'step'}" title="${esc(b.ref)}"><span aria-hidden="true">${t ? '⚡' : '↳'}</span> ${t ? 'message' : 'step' + n}</span> <code>${esc(rest)}</code>`;
  }
  if (b.kind === 'formula') return `<span class="chip c-formula"><span aria-hidden="true">ƒ</span> formula</span> <code>${esc(describeBinding(b))}</code>`;
  if (b.kind === 'template') return `<span class="chip c-template"><span aria-hidden="true">✉</span> template</span> <span class="tpl">${esc(b.template).replace(/\{([^}]+)\}/g, '<b>{$1}</b>')}</span>`;
  return `<span class="chip c-const"><span aria-hidden="true">▪</span> as taught</span> <code>${esc(short(b.value, 60))}</code>`;
}
function stepCard(s, i, editable) {
  const st = LS();
  const pend = new Set(st.draft.ambiguities.filter((a) => !st.answered.has(a.id) && a.step === i).map((a) => a.arg));
  const p = s.policy || { mode: 'never' };
  return `<li><div class="stephead"><span class="tool">${esc(toolLabel(s.tool))}</span>${s.irreversible ? ' <span class="chip c-money">final: moves money or tells others</span>' : ''}</div>
    <dl class="args">${Object.entries(s.args).map(([k, a]) => `<dt>${esc(k)}</dt><dd>${pend.has(k) ? chip(a.binding, true) : ''}${chip(a.binding)}</dd>`).join('')}</dl>
    <div class="policy">${editable ? `<label>Ask ${esc(C().who)}: <select data-policy="${i}">${['never', 'always', 'when'].map((m) => `<option value="${m}" ${p.mode === m ? 'selected' : ''}>${{ never: 'Never ask', always: 'Always ask', when: 'Ask when…' }[m]}</option>`).join('')}</select></label> ${p.mode === 'when' ? condEditor(p.when, i, 'policy') : ''} ${p.label ? `<span class="why">${esc(p.label)}</span>` : ''}` : '<span class="meta">Rules are set once the questions are answered.</span>'}</div>
    ${s.onlyIf ? `<div class="policy">Runs only when ${condEditor(s.onlyIf, i, 'onlyIf')}</div>` : ''}</li>`;
}
function condEditor(c, i, where) {
  if (typeof c.right === 'number') return `<code>${esc(c.left.replace(/^args\./, ''))}</code> ${esc(c.op)} <input type="number" step="any" value="${c.right}" data-num="${i}:${where}" aria-label="Threshold">`;
  return `<span class="chip c-trigger">${esc(describeCond(c))}</span>`;
}
function bindPolicy(st) {
  if (!st.recipe) return;
  const reset = () => { st.bt = null; st.enabled = false; st.recipe.enabled = false; };
  $$('[data-policy]').forEach((sel) => (sel.onchange = () => {
    const s = st.recipe.steps[Number(sel.dataset.policy)];
    s.policy = sel.value === 'when' ? { mode: 'when', when: s.policy.when || { left: 'args.' + Object.keys(s.args)[0], op: '>', right: 0 } } : { mode: sel.value };
    audit.write('rule_changed', { recipe: st.recipe.id, step: Number(sel.dataset.policy), policy: s.policy, by: C().owner });
    reset();
    VIEWS.recipe();
  }));
  $$('[data-num]').forEach((inp) => (inp.onchange = () => {
    const [i, where] = inp.dataset.num.split(':');
    const s = st.recipe.steps[Number(i)];
    const cond = where === 'onlyIf' ? s.onlyIf : s.policy.when;
    cond.right = Number(inp.value);
    if (where !== 'onlyIf') s.policy.label = null;
    audit.write('rule_changed', { recipe: st.recipe.id, step: Number(i), [where]: cond, by: C().owner });
    reset();
  }));
}
function answerText(a, ans) {
  if (a.kind === 'matcher') return ans.matcher?.any?.length ? `Words: ${ans.matcher.any.slice(0, 4).map((w) => `“${w}”`).join(', ')}…` : 'Every submission of this kind';
  if (a.kind === 'when') { const c = ans.onlyIf?.[a.step]; return c ? `Only when ${describeCond(c)}` : 'Always'; }
  const b = ans.args?.[a.id];
  if (b) return b.kind === 'ref' ? `Follow ${b.ref}` : b.kind === 'template' ? 'Use the quantity from the order' : `Always ${JSON.stringify(b.value)}`;
  return 'Keep it as taught';
}
function answer(ids) {
  const st = LS();
  ids.forEach((id) => st.answered.add(id));
  if (st.draft.ambiguities.every((a) => st.answered.has(a.id))) {
    st.recipe = resolve(st.draft, lesson().answers);
    st.recipe.enabled = false;
    audit.write('recipe_ready', { recipe: st.recipe.id, answered: st.answered.size, by: C().owner, tokens: 0 });
  }
  VIEWS.recipe();
}

function btView(bt) {
  const pct = (bt.same / bt.compared) * 100;
  return `<p class="score"><b class="huge">${bt.same} of ${bt.compared}</b> past ${C().unit} came out exactly like yours.</p>
    <div class="bar" role="img" aria-label="${bt.same} identical, ${bt.compared - bt.same} different"><span style="width:${pct}%"></span></div>
    <ul class="diffs">${bt.rows.filter((r) => r.verdict !== 'same').map((r) => `<li><b>${esc(r.id)}</b>${r.reasons.map((x) => `<span class="reason">${esc(x)}</span>`).join('')}${r.note ? `<span class="note">${esc(cap(C().owner))}’s note: ${esc(r.note)}</span>` : ''}</li>`).join('') || '<li>No differences.</li>'}</ul>
    ${bt.rows.some((r) => r.paused?.length) ? `<p class="meta">On ${bt.rows.filter((r) => r.paused?.length).length} of them it would have asked first, as your rules say.</p>` : ''}
    <div class="row"><button class="btn ghost small" type="button" id="re-bt">Re-run backtest</button></div>`;
}

// ---------------------------------------------------------------- teach ----
async function doTeach() {
  const L = lesson();
  const prev = LS();
  if (prev?.recipe) prev.recipe.enabled = false;
  S().L[L.key] = { recording: null, draft: null, answered: new Set(), recipe: null, bt: null, enabled: false, compileMs: 0 };
  const st = LS();
  const rec = new Recorder(C().make(), L.trigger, { taughtBy: C().owner });
  const ol = $('#teach-steps');
  ol.innerHTML = '';
  $('#teach-ctl').innerHTML = '';
  const bar = $('#recbar');
  bar.hidden = false;
  const t0 = now();
  const timer = setInterval(() => { const el = $('#rectime'); if (el) el.textContent = ((now() - t0) / 1000).toFixed(1) + ' s'; }, 100);
  const act0 = rec.act.bind(rec);
  rec.act = async (tool, args) => {
    const out = await act0(tool, args);
    ol.insertAdjacentHTML('beforeend', stepTaught(rec.steps.at(-1)));
    await sleep(reduced() ? 0 : 420);
    return out;
  };
  st.recording = await L.teach(rec);
  clearInterval(timer);
  audit.write('taught', { lesson: L.key, steps: st.recording.steps.length, by: C().owner });
  bar.innerHTML = `<span class="dot done" aria-hidden="true"></span> Recorded ${st.recording.steps.length} typed actions.`;
  $('#teach-ctl').innerHTML = '<button class="btn" type="button" id="do-compile">Stop &amp; compile</button>';
  $('#do-compile').onclick = () => {
    const t1 = now();
    st.draft = compile(st.recording, C().make());
    st.compileMs = now() - t1;
    audit.write('compile', { lesson: L.key, steps: st.draft.steps.length, questions: st.draft.ambiguities.length, ms: +st.compileMs.toFixed(3), tokens: 0 });
    go('recipe');
  };
}

// ----------------------------------------------------------------- live ----
function countersHtml(c) {
  return `<dl class="counters" aria-live="polite"><div><dt>Cases</dt><dd>${c.cases}</dd></div><div><dt>By recipe</dt><dd class="c-recipe">${c.recipe}</dd></div><div><dt>Waiting for ${esc(C().who)}</dt><dd class="c-wait">${c.waiting}</dd></div><div><dt>Agent</dt><dd class="c-agent">${c.agent}</dd></div><div><dt>Tokens so far</dt><dd>${c.tokens.toLocaleString('en-US')}</dd></div><div><dt>Cost so far</dt><dd>$${c.cost.toFixed(2)}</dd></div></dl>`;
}
function feedItem(f) {
  const cls = f.to === 'agent' ? 'agent' : f.to === 'person' || f.status === 'awaiting_approval' ? 'wait' : f.status === 'halted' ? 'halt' : 'recipe';
  const label = f.to === 'agent' ? 'Agent' : f.to === 'person' ? 'Held for ' + C().who : { awaiting_approval: 'Waiting for ' + C().who, halted: 'Stopped', rejected: 'Stopped by ' + C().who, running: 'Running', done: 'Recipe' }[f.status] || 'Recipe';
  let h = `<li class="item ${cls}" id="f-${f.id}"><div class="itemhead"><span class="t">${esc(f.time)}</span> <span class="route ${cls}">${label}</span>${f.recipe ? ` <span class="meta">${esc(f.recipe.name.split(':')[0])}</span>` : ''}<span class="timing">${f.to === 'agent' ? (f.agent?.tokens ? `${f.agent.tokens.toLocaleString('en-US')} tokens, recorded run` : '') : f.ms != null ? `${fmtMs(f.ms)} · 0 tokens${f.status === 'done' ? ' · ✓ done' : ''}` : ''}</span></div>
    ${triggerView(f.trigger, { compact: true })}`;
  if (f.plan) h += `<details class="plan"><summary>Fetch will: ${f.plan.filter((p) => !p.skip).length} steps${f.plan.some((p) => p.wait) ? ', one waits for ' + esc(C().who) : ''}</summary><ol>${f.plan.map((p) => `<li>${esc(p.label)}${p.wait ? ' <span class="chip c-wait">waits for you</span>' : ''}${p.skip ? ' <span class="meta">(skipped: its condition is not met)</span>' : ''}</li>`).join('')}</ol></details>`;
  if (f.status === 'awaiting_approval') h += approvalCard(f);
  if (f.decision) h += `<p class="okmsg">${esc(f.decision)}</p>`;
  if (f.halt != null) h += `<p class="badmsg">Stopped ${fmtMs(f.halt)} after Stop all, in the middle of a call. ${f.actions.length} step${f.actions.length === 1 ? '' : 's'} done before the stop; nothing half-done.</p>`;
  for (const r of f.replies || []) h += `<div class="bubble out">${esc(r)}</div>`;
  if (f.held) h += `<div class="approve"><p><b>Held for ${esc(C().who)}.</b> This message tries to give the AI orders, so no recipe and no agent acts on it.</p><ul class="heldlist">${f.held.findings.filter((x) => x.severity !== 'info').slice(0, 3).map((x) => `<li>${esc(x.finding.split('. ')[0])}: <code>${esc(short(x.evidence, 80))}</code></li>`).join('')}</ul></div>`;
  if (f.agent) h += agentView(f);
  return h + '</li>';
}
function approvalCard(f) {
  const nums = Object.entries(f.pending.args).filter(([, v]) => typeof v === 'number');
  return `<div class="approve" tabindex="0" data-card="${f.id}" aria-label="Approval needed. Keys: A approve, E edit, S skip">
    <p><b>This one needs you:</b> ${esc(toolLabel(f.pending.tool))} <span class="meta">${esc(short(f.pending.args, 140))}</span></p>
    <p class="why">Asks because: ${esc(f.waitWhy)} (your rule).</p>
    <div class="edit" id="edit-${f.id}" hidden>${nums.map(([k, v]) => `<label>${esc(k)} <input type="number" step="any" value="${v}" data-edit="${esc(k)}"></label>`).join(' ') || '<span class="meta">Nothing numeric to edit here.</span>'}</div>
    <div class="row"><button class="btn" type="button" data-act="approve" data-id="${f.id}">Approve</button><button class="btn ghost" type="button" data-act="edit" data-id="${f.id}">Edit</button><button class="btn ghost" type="button" data-act="skip" data-id="${f.id}">Skip</button><span class="meta">A, E or S</span></div></div>`;
}
function agentView(f) {
  const a = f.agent;
  if (a.error) return `<div class="agentbox">${esc(a.error)}</div>`;
  let h = `<div class="agentbox"><p class="handoff">New kind of case → handed to the agent.</p><p class="meta"><span class="label-rec">${a.scripted ? 'Scripted example' : 'Recorded real run'}</span> ${a.scripted ? 'no model called' : `${esc(a.model)}: ${a.tokens.toLocaleString('en-US')} tokens, ${(a.recordedMs / 1000).toFixed(1)} s when recorded`}. Replayed here through the same guards.</p>`;
  for (const ev of a.events) {
    if (ev.kind === 'blocked') h += `<p class="badmsg">Blocked by a guard: ${esc(ev.data.what)} (${esc(ev.data.rule)})</p>`;
    else if (ev.kind === 'tool_call' && ev.data.tool === 'send_reply') h += `<div class="bubble out"><span class="from">Agent’s reply</span>${esc(ev.data.args.text)}</div>`;
    else if (ev.kind === 'tool_call' && ev.data.tool === 'ask_judge') h += `<p class="ask"><b>Asks the judge:</b> ${esc(ev.data.args.question)}</p>`;
  }
  const opts = a.pending?.options;
  if (opts && !f.decided) h += `<p><b>${esc(C().agentIntro)}</b></p><div class="options">${opts.map((o) => `<div class="option"><div class="cost">${money(o.cost)}</div><b>${esc(o.label)}</b>${o.actions.map((x) => `<span class="reason">${esc(x.text)}</span>`).join('')}<button class="btn small" type="button" data-choose="${f.id}:${o.id}">Choose ${esc(o.id)}</button></div>`).join('')}</div><p class="meta">Costs computed by code from the order. The agent never sets a price.</p>`;
  if (f.decided) h += `<p class="okmsg">${esc(cap(C().who))} chose ${esc(f.decided.option.id)}: ${esc(f.decided.option.label)} (${money(f.decided.option.cost)}).</p><div class="bubble out">${esc(f.decided.reply)}</div>`;
  if (!opts && state.scen === 'judge') h += '<p class="meta">No card written, no link opened. Waiting for the judge.</p>';
  return h + '</div>';
}
function bindFeed() {
  $$('[data-act]').forEach((b) => (b.onclick = () => act(b.dataset.id, b.dataset.act)));
  $$('[data-card]').forEach((c) => (c.onkeydown = (e) => { const k = { a: 'approve', e: 'edit', s: 'skip' }[e.key.toLowerCase()]; if (k && !e.shiftKey && !e.target.matches('input')) { e.preventDefault(); act(c.dataset.card, k); } }));
  $$('[data-choose]').forEach((b) => (b.onclick = async () => {
    const [id, opt] = b.dataset.choose.split(':');
    const f = S().feed.find((x) => x.id === id);
    f.decided = await executeOption(S().toolbox, f.agent.pending, opt, { audit, by: C().owner });
    refresh(id);
  }));
}
function refresh(id) {
  const f = S().feed.find((x) => x.id === id);
  const el = $('#f-' + id);
  if (el) el.outerHTML = feedItem(f);
  const c = $('.counters');
  if (c) c.outerHTML = countersHtml(S().counters);
  bindFeed();
}
async function act(id, what) {
  const f = S().feed.find((x) => x.id === id);
  if (!f || f.status !== 'awaiting_approval') return;
  if (what === 'edit') { const e = $('#edit-' + id); e.hidden = !e.hidden; e.querySelector('input')?.focus(); return; }
  const overrides = {};
  $$(`#edit-${id} [data-edit]`).forEach((i) => { if (Number(i.value) !== f.pending.args[i.dataset.edit]) overrides[i.dataset.edit] = Number(i.value); });
  const decision = what === 'approve' ? 'approved' : 'skipped';
  const approvals = { ...(f.approvals || {}), [f.at]: decision };
  const out = await run(f.recipe, null, S().toolbox, { audit, kill, resumeFrom: f.state, approvals, overrides: Object.keys(overrides).length ? { [f.at]: overrides } : undefined, approver: C().owner });
  f.approvals = approvals;
  const last = audit.entries.at(-1);
  S().counters.waiting -= 1;
  if (out.status === 'done') S().counters.recipe += 1;
  Object.assign(f, { status: out.status, ms: f.ms + out.ms, actions: out.actions, decision: `${what === 'approve' ? (Object.keys(overrides).length ? 'Edited and approved' : 'Approved') : 'Skipped'} by ${C().who} · ${clock()} · logged #${last.hash.slice(0, 6)}`, replies: outbox(f.mark), state: out.state, at: out.at, pending: out.pending, waitWhy: out.why });
  refresh(id);
}
function outbox(mark) {
  const db = S().toolbox.ctx.db;
  return state.scen === 'petshop' ? db.outbox.slice(mark).map((o) => o.text) : db.cards.slice(mark).map(cardText);
}

// Intent preview: a dry run lists what Fetch will do, and which step will wait.
async function plan(recipe, trigger) {
  const all = Object.fromEntries(recipe.steps.map((_, i) => [i, 'approved']));
  const dry = await run(recipe, trigger, C().make(), { dryRun: true, approvals: all });
  const firstStop = await run(recipe, trigger, C().make(), { dryRun: true });
  const done = new Set(dry.actions.map((a) => a.tool));
  return recipe.steps.map((s, i) => ({ label: toolLabel(s.tool), skip: !done.has(s.tool), wait: firstStop.status === 'awaiting_approval' && firstStop.at === i }));
}

async function runQueue() {
  if (kill.engaged) return;
  const P = S();
  P.toolbox = C().make({ latencyMs: state.slow ? 300 : 0 });
  P.feed = [];
  P.counters = { cases: 0, recipe: 0, waiting: 0, agent: 0, tokens: 0, cost: 0 };
  if (state.stage !== 'live') go('live'); else VIEWS.live();
  state.inflight = 0;
  const paint = () => { const fe = $('#feed'); if (fe) { fe.innerHTML = P.feed.map(feedItem).join(''); const c = $('.counters'); if (c) c.outerHTML = countersHtml(P.counters); bindFeed(); } };
  for (const m of C().inbox) {
    if (kill.engaged) break;
    const r = route(m.trigger, recipes(), { escalate: C().escalate });
    audit.write('route', { case: m.id, to: r.recipe ? r.recipe.id : 'agent', why: r.why });
    const db = P.toolbox.ctx.db;
    const mark = state.scen === 'petshop' ? db.outbox.length : db.cards.length;
    const f = { id: m.id, time: clock(), trigger: m.trigger, to: r.recipe ? 'recipe' : r.to, recipe: r.recipe, mark, why: r.why };
    P.feed.unshift(f);
    P.counters.cases += 1;
    if (r.recipe) {
      f.plan = await plan(r.recipe, m.trigger);
      f.status = 'running';
      paint();
      state.inflight += 1;
      const out = await run(r.recipe, m.trigger, P.toolbox, { audit, kill });
      state.inflight -= 1;
      Object.assign(f, { status: out.status, ms: out.ms, state: out.state, at: out.at, pending: out.pending, waitWhy: out.why, actions: out.actions, halt: out.status === 'halted' ? out.haltLatencyMs : null, replies: outbox(mark) });
      if (out.status === 'done') P.counters.recipe += 1;
      if (out.status === 'awaiting_approval') P.counters.waiting += 1;
      if (out.status === 'halted') { state.lastHalt = out.haltLatencyMs; paint(); break; }
    } else if (r.to === 'person') {
      P.counters.waiting += 1;
      f.held = r;
    } else {
      P.counters.agent += 1;
      f.agent = await agentCase(m);
      if (f.agent.tokens) { P.counters.tokens += f.agent.tokens; P.counters.cost += f.agent.cost || 0; }
    }
    paint();
    await sleep(state.slow || reduced() ? 0 : 160);
  }
  if (kill.engaged) showHalted();
}

async function agentCase(m) {
  if (!state.agentRuns) { try { state.agentRuns = await (await fetch('web/agent_runs.json')).json(); } catch { state.agentRuns = {}; } }
  const rec = state.agentRuns[`${state.scen}_${m.id}`];
  if (!rec) return { error: 'No recorded agent run for this case.' };
  const start = audit.entries.length;
  try {
    const res = await runAgent({ llm: replayer(rec), model: rec.model, system: C().system, toolbox: S().toolbox, prompt: rec.prompt, audit, kill });
    const u = rec.turns.reduce((acc, t) => ({ i: acc.i + (t.response.usage?.input_tokens || 0), o: acc.o + (t.response.usage?.output_tokens || 0) }), { i: 0, o: 0 });
    return { model: rec.model, scripted: !!rec.scripted, tokens: rec.tokens ?? res.tokens, cost: (u.i * 4 + u.o * 20) / 1e6, recordedMs: rec.ms ?? 0, events: audit.entries.slice(start), pending: S().toolbox.ctx.pendingOptions, final: res.final };
  } catch (e) {
    return { error: e.name === 'Halted' ? 'Stopped by Stop all.' : String(e.message || e) };
  }
}

// --------------------------------------------------------------- safety ----
function auditRow(e) {
  const d = e.data || {};
  const who = d.by === 'agent' ? 'agent' : d.by ? 'you' : 'recipe';
  const what = { tool_call: `call ${d.tool}`, tool_result: `result ${d.tool}`, approval: `${d.decision} ${d.tool}`, approval_requested: `waits: ${d.tool}`, halt: 'stopped', blocked: `blocked ${d.what}`, route: `route ${d.case}` }[e.kind] || e.kind.replace(/_/g, ' ');
  const detail = d.why || d.rule || d.summary || (d.args ? short(d.args, 70) : '') || (d.latency_ms != null ? d.latency_ms + ' ms' : '') || (d.recipe || '');
  return `<tr><td class="num">${esc(e.ts.slice(11, 19))}</td><td>${who}</td><td>${esc(what)}</td><td><code>${esc(e.hash.slice(0, 8))}</code></td><td>${esc(short(detail, 90))}</td></tr>`;
}
function showHalted() {
  const ms = state.lastHalt;
  $('#halted-text').textContent = ms != null ? `Everything stopped in ${fmtMs(ms)}, in the middle of a call. Nothing was left half-done. Nothing runs until you resume.` : 'Everything stopped. Nothing runs until you resume.';
  $('#halted').hidden = false;
}
function stopAll() {
  if (kill.engaged) return;
  state.lastHalt = null;
  kill.engage('Stop all pressed');
  audit.write('kill_switch', { engaged: true, by: 'person', runs_in_flight: state.inflight });
  showHalted();
}
function resume() {
  kill.resume();
  audit.write('kill_switch', { engaged: false, by: 'person' });
  $('#halted').hidden = true;
}

// ----------------------------------------------------------------- tour ----
const TOUR = {
  petshop: [
    ['Show Fetch how you fix a late order. Every click becomes a typed action.', async () => { S().lesson = 0; go('teach', { scroll: true }); await sleep(300); await doTeach(); }],
    ['Code turns the steps into a recipe, and asks about what it can’t prove.', async () => { $('#do-compile')?.click(); focusStage(); await sleep(1200); ($('#answer-all') || $('[data-answer]'))?.click(); }],
    ['Tried on 10 past orders first. Each difference comes with its reason.', async () => { go('backtest', { scroll: true }); await sleep(400); $('#do-bt')?.click(); }],
    ['Turn it on. New cases run alone: 0 tokens, a fraction of a millisecond.', async () => { $('#turn-on')?.click(); focusStage(); await sleep(300); await runQueue(); }],
    ['Anything sensitive waits for you. One click, and the recipe finishes.', async () => { const c = $('[data-card]'); focusStage('[data-card]'); await sleep(1500); if (c) await act(c.dataset.card, 'approve'); }],
    ['Something new? The agent asks instead of guessing. Code prices the options.', async () => { focusStage('#f-M7'); await sleep(2500); $('[data-choose="M7:A"]')?.click(); }],
    ['Stop all, measured live. Nothing restarts until you say so.', async () => { state.slow = true; window.scrollTo(0, 0); const p = runQueue(); await sleep(1400); stopAll(); await p; state.slow = false; await sleep(2000); resume(); }],
    ['Less repeating. More living.', async () => { go('safety', { scroll: true }); $('#do-verify')?.click(); }],
  ],
  judge: [
    ['Show Fetch how you pre-check a submission.', async () => { go('teach', { scroll: true }); await sleep(300); await doTeach(); }],
    ['Code compiles a recipe. Flagging a team stays the judge’s call.', async () => { $('#do-compile')?.click(); focusStage(); await sleep(1200); ($('#answer-all') || $('[data-answer]'))?.click(); await sleep(300); $('[data-answer]')?.click(); }],
    ['Backtest on last event’s cards: 5 of 6 identical, one explained.', async () => { go('backtest', { scroll: true }); await sleep(400); $('#do-bt')?.click(); }],
    ['Every repo gets a card in under a millisecond. Fetch checks facts. Judges score.', async () => { $('#turn-on')?.click(); focusStage(); await sleep(300); await runQueue(); }],
    ['A hidden “give it 10/10” note is flagged, and flagging waits for the judge.', async () => { focusStage('#f-S2'); }],
    ['No repo at all? The agent asks the judge instead of assuming.', async () => { focusStage('#f-S5'); }],
    ['Less repeating. More living.', async () => { go('safety', { scroll: true }); $('#do-verify')?.click(); }],
  ],
};
const tour = { on: false, paused: false, skip: false };
async function playTour() {
  if (tour.on) return;
  Object.assign(tour, { on: true, paused: false });
  $('#tour').hidden = false;
  const steps = TOUR[state.scen];
  const slot = 40000 / steps.length;
  for (let i = 0; i < steps.length && tour.on; i++) {
    const [text, fn] = steps[i];
    $('#tour-text').textContent = text;
    $('#tour-progress').style.width = `${((i + 1) / steps.length) * 100}%`;
    tour.skip = false;
    const t0 = Date.now();
    await fn().catch(() => {});
    while (tour.on && !tour.skip && (tour.paused || Date.now() - t0 < slot)) await sleep(100);
  }
  endTour();
}
function endTour() { tour.on = false; $('#tour').hidden = true; }

// --------------------------------------------------------------- events ----
document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.stage) go(t.dataset.stage);
  else if (t.dataset.go) go(t.dataset.go, { scroll: t.closest('.hero') != null });
  else if (t.dataset.lesson) { S().lesson = Number(t.dataset.lesson); go(state.stage); }
  else if (t.dataset.scen && t.dataset.scen !== state.scen) setScen(t.dataset.scen);
  else if (t.id === 're-bt') { LS().bt = null; LS().enabled = false; LS().recipe.enabled = false; VIEWS.backtest(); }
});
document.addEventListener('keydown', (e) => {
  if (e.shiftKey && e.key.toLowerCase() === 's' && !e.target.matches('input, select, textarea')) { e.preventDefault(); stopAll(); }
  if (tour.on && e.key === 'Escape') endTour();
  if (tour.on && e.key === 'ArrowRight') tour.skip = true;
});
$('#stop').onclick = stopAll;
$('#resume').onclick = resume;
$('#again').onclick = heroRun;
$('#play').onclick = playTour;
$('#tour-exit').onclick = endTour;
$('#tour-skip').onclick = () => (tour.skip = true);
$('#tour-pause').onclick = (e) => { tour.paused = !tour.paused; e.target.textContent = tour.paused ? 'Resume' : 'Pause'; };

window.fetchDemo = { runQueue, stopAll, resume, playTour, act, go, setScen, state, per };

(async () => {
  renderShell();
  renderRail();
  await prepare(state.scen);
  renderNumbers();
  heroRun();
  go('teach');
  if (new URLSearchParams(location.search).get('autoplay') === '1') playTour();
})();
