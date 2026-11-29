// Fetch demo. Everything here runs the real engine in the browser on sample
// data: recorder, code-only compiler, runtime, router, backtest, guarded agent
// (replaying a recorded real model run), kill switch and hash-chained audit.
// The page is an app window (five steps, buttons and results only, one action
// bar) with Fetchy beside it, who tells the story in text and voice.
import { Recorder } from '../src/core/recorder.js';
import { compile, resolve } from '../src/core/compiler.js';
import { run, describeCond } from '../src/core/runtime.js';
import { route } from '../src/core/router.js';
import { backtest } from '../src/core/backtest.js';
import { AuditLog, verify } from '../src/core/audit.js';
import { KillSwitch } from '../src/core/killswitch.js';
import { runAgent, replayer, PETSHOP_SYSTEM, JUDGE_SYSTEM } from '../src/core/agent.js';
import { now, deepEqual } from '../src/core/util.js';
import * as pet from '../src/scenarios/petshop/index.js';
import { teach as petTeach } from '../src/scenarios/petshop/script.js';
import { CUSTOMERS, CATALOG } from '../src/scenarios/petshop/data.js';
import { executeOption } from '../src/scenarios/petshop/decide.js';
import * as jud from '../src/scenarios/judge/index.js';
import { teach as judgeTeach } from '../src/scenarios/judge/script.js';
import { t, tr, setLang, LANG, fmtMs, usd, num, condText, condParts, prodName, monthName } from './i18n.js?v=12';
import { GUIDE } from './guide.js?v=9';
import { voice } from './voice.js?v=9';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** A reply's text; the AI disclosure the guard appends shows as its own note at the end. */
const replyHtml = (text) => {
  const i = text.lastIndexOf('\n\n');
  const tail = i >= 0 ? text.slice(i + 2) : '';
  return /AI assistant|assistente de IA/.test(tail) ? `${esc(text.slice(0, i))}<span class="disc">${esc(tail)}</span>` : esc(text);
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (v, n = 90) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const clock = () => new Date().toTimeString().slice(0, 8);
const cond = (c) => condText(c, describeCond);

// ------------------------------------------------------------ scenarios ----
const lessonOf = (L, key, teach) => ({ key, title: L.title, trigger: L.trigger, answers: L.answers, teach });
const SC = {
  petshop: {
    lessons: ['usual', 'late', 'wrong'].map((key) => lessonOf(pet.LESSONS[key], key, (rec) => petTeach(rec, key))),
    make: (o) => pet.makePetshop(o), history: (id) => pet.HISTORY[id], histTb: pet.historyToolbox,
    inbox: pet.INBOX, escalate: pet.ESCALATE, system: PETSHOP_SYSTEM, hero: 'M5', stopCase: 'M1', taughtBy: 'owner',
  },
  judge: {
    lessons: [lessonOf(jud.LESSON, 'pre-check', (rec) => judgeTeach(rec))],
    make: (o) => jud.makeJudge(o), history: (id) => jud.HISTORY[id], histTb: jud.historyToolbox,
    inbox: jud.INBOX, escalate: jud.ESCALATE, system: JUDGE_SYSTEM, hero: 'S2', stopCase: 'S1', taughtBy: 'judge',
  },
};
const STAGES = ['teach', 'recipe', 'backtest', 'live', 'safety', 'result'];
// Minutes a case takes by hand. An estimate, and the page labels it as one.
const HAND_MIN = { petshop: 5, judge: 15 };

const audit = new AuditLog();
const kill = new KillSwitch();
const params = new URLSearchParams(location.search);
const state = { scen: params.get('s') === 'judge' ? 'judge' : 'petshop', stage: 'teach', results: null, agentRuns: null, inflight: 0, browser: null, lastHalt: null, recording: null, running: null, bar: null };
const per = {};
const fresh = () => ({ lesson: 0, L: {}, feed: [], toolbox: null, counters: null, ready: false, ran: false, safety: {} });
for (const k of Object.keys(SC)) per[k] = fresh();
const S = () => per[state.scen];
const C = () => SC[state.scen];
const lesson = () => C().lessons[S().lesson];
const LS = () => S().L[lesson().key];
const toolLabel = (name) => tr(C().make().tools[name]?.label || name);
const recipes = () => C().lessons.map((l) => S().L[l.key]).filter((st) => st?.enabled && st.recipe).map((st) => st.recipe);
/** Words about the person in charge, in the page language. */
const W = () => { const s = state.scen; return { who: t('who.' + s), whoTo: t('whoTo.' + s), by: t('by.' + s), Owner: t('whoCap.' + s), ownerOf: t('ownerOf.' + s), unit: t('unit.' + s) }; };

// The owner taught these earlier, so the page opens with recipes already on
// and the inbox works from any step. The flow lets you watch each part again.
async function prepare(scen) {
  const P = per[scen];
  if (P.ready) return;
  for (const L of SC[scen].lessons) {
    const recording = await L.teach(new Recorder(SC[scen].make(), L.trigger, { taughtBy: SC[scen].taughtBy }));
    const t0 = now();
    const draft = compile(recording, SC[scen].make());
    const compileMs = now() - t0;
    const recipe = resolve(draft, L.answers);
    const bt = await backtest({ ...recipe, enabled: true }, SC[scen].history(recipe.id), SC[scen].histTb);
    recipe.enabled = true;
    P.L[L.key] = { recording, draft, compileMs, answered: new Set(draft.ambiguities.map((a) => a.id)), recipe, bt, enabled: true, shown: false, flow: {} };
  }
  P.toolbox = SC[scen].make();
  P.counters = { cases: 0, recipe: 0, waiting: 0, agent: 0, tokens: 0, cost: 0 };
  P.ready = true;
  audit.write('ready', { scenario: scen, recipes: SC[scen].lessons.map((l) => P.L[l.key].recipe.id), note: 'taught earlier by the ' + SC[scen].taughtBy });
}

// ------------------------------------------------------------- language ----
const g = (k) => GUIDE[LANG][k] ?? GUIDE.en[k] ?? k;
function applyStatic() {
  document.title = t('doc.title');
  $$('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
  $$('[data-i18n-html]').forEach((el) => (el.innerHTML = t(el.dataset.i18nHtml)));
  $$('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  $$('[data-i18n-title]').forEach((el) => (el.title = t(el.dataset.i18nTitle)));
  $$('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === LANG)));
  const other = $('#other-lang');
  other.href = '?lang=' + (LANG === 'pt' ? 'en' : 'pt') + (state.scen === 'judge' ? '&s=judge' : '');
  other.lang = LANG === 'pt' ? 'en' : 'pt-BR';
  $('#guide-name').textContent = g('name');
  $('#guide-role').textContent = g('role');
  $('#again').textContent = g('ui.again');
  $('#play').textContent = g('ui.play');
  $('#tour-pause').textContent = g(tour.paused ? 'ui.resume' : 'ui.pause');
  $('#tour-next').textContent = g('ui.next');
  $('#tour-exit').textContent = g('ui.exit');
  $('#guide-tap').textContent = g('ui.tap');
  paintSound();
}
function paintSound() {
  $('#sound').setAttribute('aria-pressed', String(voice.on));
  $('#sound-ico').textContent = voice.on ? '🔊' : '🔇';
  $('#sound-text').textContent = g(voice.on ? 'ui.sound.on' : 'ui.sound.off');
}
function switchLang(l) {
  if (l === LANG) return;
  setLang(l);
  const u = new URL(location.href);
  u.searchParams.set('lang', LANG);
  history.replaceState(null, '', u);
  applyStatic();
  renderShell();
  renderNumbers();
  go(state.stage);
  if (!$('#halted').hidden) showHalted();
}

// ---------------------------------------------------------------- shell ----
function renderShell() {
  $$('[data-scen]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.scen === state.scen)));
  $('#win-title').textContent = t('win.' + state.scen);
  document.body.dataset.scen = state.scen;
}
function done(stage) {
  const st = LS();
  return { teach: st?.flow.teach, recipe: st?.flow.recipe, backtest: st?.flow.backtest, live: S().ran, safety: S().safety.verified, result: S().resultSeen }[stage];
}
// A step shows as done only when every step before it is done too, so the
// rail never shows a later step checked while an earlier one is open. A step
// that has just been checked pops once.
const seen = new Set();
function renderRail() {
  let prefix = true;
  $('#rail').innerHTML = STAGES.map((k, i) => {
    prefix = prefix && !!done(k);
    const d = prefix && state.stage !== k;
    const id = state.scen + '|' + k;
    const just = d && !seen.has(id);
    if (d) seen.add(id);
    return `<li><button type="button" data-stage="${k}" class="${d ? 'done' : ''}${just ? ' just' : ''}" ${state.stage === k ? 'aria-current="step"' : ''}><span class="n" aria-hidden="true">${d ? '✓' : i + 1}</span>${t('stage.' + k)}</button></li>`;
  }).join('');
  // On a narrow screen the rail scrolls sideways: keep the current step in view.
  const ol = $('#rail');
  const cur = $('[aria-current]', ol);
  if (cur && ol.scrollWidth > ol.clientWidth) ol.scrollLeft += cur.getBoundingClientRect().left - ol.getBoundingClientRect().left - 16;
}
function go(stage, { scroll = false } = {}) {
  state.stage = stage;
  renderRail();
  VIEWS[stage]();
  if (scroll) scrollToFlow();
}
const headerH = () => $('.top').offsetHeight;
function scrollToFlow() {
  const y = $('#flow').getBoundingClientRect().top + scrollY - headerH() - 4;
  scrollTo({ top: Math.max(0, y), behavior: reduced() ? 'auto' : 'smooth' });
}
/** Brings an element into view below the sticky header, above the action bar. */
function focusEl(sel) {
  const el = typeof sel === 'string' ? $(sel) : sel;
  if (!el) return false;
  const y = el.getBoundingClientRect().top + scrollY - headerH() - 24;
  scrollTo({ top: Math.max(0, y), behavior: reduced() ? 'auto' : 'smooth' });
  $$('.spot').forEach((x) => x.classList.remove('spot'));
  el.classList.add('spot');
  return true;
}

async function setScen(s) {
  if (state.running) return;
  state.scen = s;
  const u = new URL(location.href);
  u.searchParams.set('s', s === 'judge' ? 'judge' : 'pet');
  history.replaceState(null, '', u);
  renderShell();
  applyStatic();
  await prepare(s);
  go('teach');
}

// ---------------------------------------------------------------- action bar
// One bar for the whole flow: Back on the left, what is happening in the
// middle, the next action on the right. Views only change its words.
function setBar({ status = '', label, on = null, disabled = false, busy = false }) {
  state.bar = { on };
  const i = STAGES.indexOf(state.stage);
  const fin = state.stage === 'final';
  const back = $('#back');
  back.style.visibility = i === 0 ? 'hidden' : 'visible';
  back.onclick = () => go(fin ? 'result' : STAGES[i - 1], { scroll: true });
  $('#ab-step').textContent = fin ? t('fin.step') : t('stepof', { i: i + 1, n: STAGES.length }) + ' · ' + t('stage.' + state.stage);
  $('#ab-status').innerHTML = status;
  const p = $('#primary');
  p.innerHTML = label;
  p.disabled = disabled || !on || kill.engaged;
  p.setAttribute('aria-busy', String(busy));
  const jump = $('#jump-pending');
  if (jump) jump.onclick = () => focusEl($('[data-card], .options')?.closest('.item'));
  narrate();
}
let primaryBusy = false;
async function runPrimary() {
  if (kill.engaged) return nudgeHalted();
  if (primaryBusy || $('#primary').disabled) return;
  const fn = state.bar?.on;
  if (!fn) return;
  primaryBusy = true;
  try { await fn(); } finally { primaryBusy = false; }
}
/** Shows which button is about to be pressed, then presses it (guided demo and video). */
async function press() {
  const b = $('#primary');
  b.classList.add('hint');
  await sleep(reduced() ? 0 : 900);
  b.classList.remove('hint');
  await runPrimary();
}

// ------------------------------------------------------------- Fetchy ----
// What Fetchy says depends only on where you are: the step, the task, and
// whether it is done. The same state never repeats a line on a re-render.
const introSeen = {};
let said = '';
let lastKeys = [];
function guideKeys() {
  if (kill.engaged) return ['g.halted'];
  const s = state.scen;
  const st = LS();
  const key = lesson().key;
  switch (state.stage) {
    case 'teach':
      if (state.recording != null) return ['g.teach.rec'];
      if (st?.shown) return ['g.teach.done'];
      return introSeen[s] ? ['g.teach.' + key] : ['g.intro.' + s, 'g.teach.' + key];
    case 'recipe':
      if (!st?.draft) return ['g.need.recipe'];
      return [st.recipe ? 'g.recipe.done' : 'g.recipe.ask'];
    case 'backtest':
      if (!st?.recipe) return ['g.need.answers'];
      if (!st.flow.btRun) return [key === 'usual' ? 'g.bt.usual' : 'g.bt.wait'];
      if (!st.enabled) return [key === 'usual' && st.bt.same === 5 && st.bt.compared === 6 ? 'g.bt.ran.usual' : 'g.bt.ran'];
      return ['g.bt.on'];
    case 'live':
      if (state.running) return ['g.live.running'];
      if (!S().ran) return ['g.live.wait.' + s];
      return [s === 'judge' ? 'g.live.done.judge' : S().counters.agent === 1 ? 'g.live.done.petshop' : 'g.live.done'];
    case 'result':
      return [S().ran ? 'g.result.' + s : 'g.need.live'];
    case 'final':
      return ['g.final'];
    default:
      return ['g.sf'];
  }
}
function narrate({ force = false, pre = [] } = {}) {
  const keys = guideKeys();
  const sig = [LANG, state.scen, state.stage, keys.at(-1)].join('|');
  if (!force && sig === said) return;
  said = sig;
  if (keys[0] === 'g.intro.' + state.scen) introSeen[state.scen] = true;
  speak([...pre, ...keys]);
}
/** Writes the lines in Fetchy's bubble and says them, one after the other. */
function speak(keys) {
  lastKeys = keys;
  const lines = keys.map(g);
  const box = $('#guide-text');
  box.innerHTML = lines.map((l, i) => `<p data-l="${i}">${esc(l)}</p>`).join('');
  box.classList.remove('pop');
  void box.offsetWidth;
  box.classList.add('pop');
  voice.say(lines, { onLine: (i) => $$('#guide-text p').forEach((p) => p.classList.toggle('now', Number(p.dataset.l) === i)) });
}

// --------------------------------------------------------- case views ----
function triggerView(tg, { compact = false } = {}) {
  if (tg.kind === 'message') {
    const c = CUSTOMERS[tg.customer_id];
    return `<div class="bubble"><span class="from">${esc(c?.name || tg.customer_id)}${c ? ` <span class="meta">${esc(t('from.human', { pet: c.pet }))}</span>` : ''}${tg.order_id ? ` <span class="meta">${esc(t('from.order', { id: tg.order_id }))}</span>` : ''}</span>${esc(tr(tg.text))}</div>`;
  }
  const head = tg.repo ? t('from.sub', { repo: `<code>${esc(tg.repo)}</code>` }) : esc(t('from.norepo', { team: tg.team }));
  const kick = esc(t('from.kick', { k: tg.kickoff.slice(0, 16).replace('T', ' '), f: tg.freeze.slice(0, 16).replace('T', ' ') }));
  return `<div class="bubble repo"><span class="from">${head}</span>${tg.text ? esc(tr(tg.text)) : compact ? '' : `<span class="meta">${kick}</span>`}</div>`;
}

/** The judge's card: rule risks first, then things to double-check, then what was checked. Never a score. */
function judgeCard(c, { compact = false } = {}) {
  if (!c) return '';
  const fam = (f) => f.check.split(':')[0];
  const seen = new Set();
  const take = (sev) => c.findings.filter((f) => f.severity === sev && !seen.has(fam(f)) && seen.add(fam(f)));
  const risks = take('dq-risk');
  const warns = take('warn');
  const oks = c.findings.filter((f) => f.severity === 'info');
  const li = (f, icon) => `<li><span class="sev" aria-hidden="true">${icon}</span><span>${esc(tr(f.finding))}${f.evidence ? ` <code>${esc(short(f.evidence, 70))}</code>` : ''}</span></li>`;
  const block = (cls, title, list, icon) => (list.length ? `<p class="jt ${cls}">${title}</p><ul class="jl ${cls}">${list.map((f) => li(f, icon)).join('')}</ul>` : '');
  return `<div class="jcard"><p class="jhead">${t('card.title')}: <code>${esc(c.repo)}</code></p><p class="jsum">${esc(tr(c.headline))}</p>
    ${block('risk', t('card.risks'), risks, '⚠')}${block('warn', t('card.warns'), warns, '?')}${compact ? '' : block('ok', t('card.ok'), oks, '✓')}
    <p class="jscore">${t('card.score')}</p></div>`;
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
  const agentS = a ? num(a.median_ms / 1000, 1) + ' s' : '…';
  $('#why-agent-n').textContent = a ? `≈ ${num(a.median_tokens)} tokens · ${agentS}` : '…';
  $('#why-recipe-n').textContent = `0 tokens · ${recipeMs != null ? fmtMs(recipeMs) : '…'}`;
  $('#numbers').innerHTML = `
    <div class="pair"><dt>${t('n.repeat')}</dt>
      <dd><span class="who recipe">${t('n.recipe')}</span> <b>0 ${t('n.tokens')}</b> · <b>${recipeMs != null ? fmtMs(recipeMs) : '…'}</b></dd>
      <dd><span class="who agent">${t('n.agent')}</span> <b>${a ? num(a.median_tokens) : '…'} ${t('n.tokens')}</b> · <b>${agentS}</b></dd>
      <dd class="n">${t('n.medians', { cases: rc.length, reps: r?.recipe_cases?.[0]?.reps || 300, runs: a?.routine?.length || 6 })}</dd></div>
    <div><dt>${t('n.bt')}</dt><dd><b class="huge">${r ? `${r.backtest_total.same}/${r.backtest_total.compared}` : '…'}</b> ${t('n.identical')}</dd><dd class="n">${r ? t('n.withreasons', { n: r.backtest_total.compared - r.backtest_total.same }) : ''}</dd></div>
    <div><dt>${t('n.stop')}</dt><dd><b class="huge">${stopMs != null ? fmtMs(stopMs) : '…'}</b></dd><dd class="n">${b ? t('n.stop.browser', { n: b.stops }) : k ? t('n.stop.ci', { n: k.runs }) : ''}</dd></div>
    <div><dt>${t('n.cost')}</dt><dd><b class="huge">${usd(0)}</b></dd><dd class="n">${t('n.cost.agent', { usd: a ? usd(a.median_cost_usd) : '…' })}</dd></div>`;
  $('#numbers-src').innerHTML = (b
    ? t('n.src.browser', { runs: b.runs, stops: b.stops, model: esc(a?.model || '') })
    : t('n.src.ci', { f1: '<code>bench/recipe_bench.mjs</code>', f2: '<code>bench/agent_bench.mjs</code>', model: esc(a?.model || '') }))
    + ` <button class="link" id="measure" type="button">${t(b ? 'n.measure.again' : 'n.measure')}</button>`;
  $('#measure').onclick = measureHere;
}
async function measureHere() {
  $('#measure').disabled = true;
  $('#measure').textContent = t('n.measuring');
  await prepare('petshop');
  const rs = Object.values(per.petshop.L).map((x) => ({ ...x.recipe, enabled: true }));
  const ms = [];
  for (const m of pet.INBOX) {
    const r = route(m.trigger, rs, { escalate: pet.ESCALATE });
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
// Inside the app: a short title, then buttons and results. Fetchy explains.
const stageHead = (h2) => `<h2 class="sth">${h2}</h2>`;

const VIEWS = {
  teach() {
    const L = lesson();
    const st = LS();
    const shown = st?.shown;
    $('#stage').innerHTML = `${stageHead(t('teach.h2'))}
      ${lessonTabs()}
      <div class="grid2">
        <div>${triggerView(L.trigger)}
          <div id="recbar" class="recbar" ${state.recording != null || shown ? '' : 'hidden'}><span class="dot ${shown ? 'done' : ''}" aria-hidden="true"></span> <span id="rectext">${shown ? t('teach.recorded', { n: st.recording.steps.length }) : ''}</span></div></div>
        <div><h3 class="h3">${t('teach.actions')}</h3>
          <ol class="steps" id="teach-steps">${shown ? st.recording.steps.map(stepTaught).join('') : ''}</ol>
          ${shown ? '' : `<p class="empty" id="teach-empty">${t('teach.empty')}</p>`}</div>
      </div>`;
    barTeach();
  },

  recipe() {
    const st = LS();
    if (!st?.draft) return needFirst('teach', t('need.recipe'));
    const open = st.draft.ambiguities.filter((a) => !st.answered.has(a.id));
    const shown = st.recipe || st.draft;
    $('#stage').innerHTML = `${stageHead(t('recipe.h2'))}
      ${lessonTabs()}
      <p class="proof"><span class="meta">${t('recipe.proof')}</span> <span class="chip c-step">0 tokens</span> <span class="chip c-const">${fmtMs(st.compileMs)}</span></p>
      <div class="review ${open.length ? 'open' : 'done'}">
        <h3 class="h3">${open.length ? t('recipe.toask', { n: open.length }) : t('recipe.allset')}</h3>
        <ul class="qs">${st.draft.ambiguities.map((a) => `<li class="${st.answered.has(a.id) ? 'answered' : ''}"><span class="q">${esc(tr(a.question))}</span>
          ${st.answered.has(a.id) ? `<span class="a">✓ ${esc(answerText(a, lesson().answers))}</span>` : `<button class="btn small ghost" type="button" data-answer="${esc(a.id)}">${esc(answerText(a, lesson().answers))}</button>`}</li>`).join('')}</ul>
      </div>
      ${st.recipe ? `<div class="rcard"><p class="rname">${esc(tr(st.recipe.name))}</p><p class="desc">${esc(tr(st.recipe.description))}</p></div>` : ''}
      <p class="legend"><span>${t('legend.title')}</span> <span class="chip c-trigger"><span aria-hidden="true">⚡</span> ${t('chip.message')}</span> ${t('legend.trigger')} <span class="chip c-step"><span aria-hidden="true">↳</span> ${t('chip.step')}</span> ${t('legend.step')} <span class="chip c-formula"><span aria-hidden="true">ƒ</span> ${t('chip.formula')}</span> ${t('legend.formula')} <span class="chip c-template"><span aria-hidden="true">✉</span> ${t('chip.template')}</span> ${t('legend.template')} <span class="chip c-const"><span aria-hidden="true">▪</span> ${t('chip.const')}</span> ${t('legend.const')}</p>
      <ol class="steps cards">${shown.steps.map((s, i) => stepCard(s, i, !!st.recipe)).join('')}</ol>`;
    $$('[data-answer]').forEach((b) => (b.onclick = () => answer([b.dataset.answer])));
    bindPolicy(st);
    if (open.length) setBar({ status: t('recipe.toask', { n: open.length }), label: t('recipe.answerall', { owner: W().who, n: open.length }), on: () => answer(open.map((a) => a.id)) });
    else setBar({ status: t('recipe.allset'), label: t('recipe.next'), on: () => go('backtest', { scroll: true }) });
  },

  backtest() {
    const st = LS();
    if (!st?.recipe) return needFirst('recipe', t('need.answers'));
    const cases = C().history(st.recipe.id);
    const fresh = st.flow.btRun;
    $('#stage').innerHTML = `${stageHead(t('bt.h2'))}
      ${lessonTabs()}
      ${fresh ? btView(st.bt, cases) : `<p class="empty">${t('bt.wait')}</p>`}`;
    const score = fresh ? t('bt.scoreShort', { same: st.bt.same, n: st.bt.compared }) + '. ' : '';
    if (!fresh) setBar({ status: t('bt.offwhy'), label: t('bt.do'), on: runBacktest });
    else if (!st.enabled) setBar({ status: score, label: t('bt.on'), on: turnOn });
    else setBar({ status: score + t('bt.isOn'), label: t('bt.next'), on: () => go('live', { scroll: true }) });
  },

  live() {
    const P = S();
    const off = C().lessons.filter((l) => !P.L[l.key]?.enabled);
    $('#stage').innerHTML = `${stageHead(t('live.h2.' + state.scen))}
      ${countersHtml(P.counters)}
      ${off.length ? `<p class="meta">${t('live.off', { list: off.map((l) => esc(tr(l.title))).join(', ') })}</p>` : ''}
      ${P.ran && !state.running ? `<p class="rerun"><button class="link" id="rerun" type="button">${t('live.rerun')}</button></p>` : ''}
      <ol class="feed" id="feed">${P.feed.map(feedItem).join('')}</ol>
      ${state.scen === 'judge' ? `<p class="judgefoot">${t('judgefoot')}</p>` : ''}`;
    const rr = $('#rerun');
    if (rr) rr.onclick = () => runQueue();
    bindFeed();
    barLive();
  },

  safety() {
    const runs = S().feed.filter((f) => f.to === 'recipe' && f.status === 'done');
    const sf = S().safety;
    $('#stage').innerHTML = `${stageHead(t('sf.h2'))}
      <div class="demos">
        <section class="demo" aria-labelledby="d1"><h3 class="h3" id="d1">${t('sf.stop.h')}</h3><p>${t('sf.stop.p')}</p>
          <p class="out ${sf.stop ? 'ok' : ''}" id="stop-out" role="status">${esc(msg(sf.stop))}</p>
          <div class="row"><button class="btn ghost" type="button" id="do-stopdemo">${t('sf.stop.do')}</button></div></section>
        <section class="demo" aria-labelledby="d2"><h3 class="h3" id="d2">${t('sf.audit.h')}</h3><p>${t('sf.audit.p')}</p>
          <p class="out ${sf.audit?.ok === false ? 'bad' : sf.audit ? 'ok' : ''}" id="verify-out" role="status">${esc(msg(sf.audit))}</p>
          <div class="row"><button class="btn ghost" type="button" id="do-verify">${t('sf.verify')}</button><button class="btn ghost" type="button" id="do-tamper">${t('sf.tamper')}</button></div>
          <button class="link" type="button" id="do-dl">${t('sf.dl')}</button></section>
        <section class="demo" aria-labelledby="d3"><h3 class="h3" id="d3">${t('sf.replay.h')}</h3><p>${t('sf.replay.p')}</p>
          <p class="out ${sf.replay?.same ? 'ok' : sf.replay ? 'bad' : ''}" id="replay-out" role="status">${esc(msg(sf.replay))}</p>
          <div class="row"><select id="replay-pick" aria-label="${t('sf.replay.pick')}" ${runs.length ? '' : 'disabled'}>${runs.map((f, i) => `<option value="${i}">${esc(f.id)}: ${esc(tr(f.recipe.name).split(':')[0])}</option>`).join('') || `<option>${t('sf.replay.none')}</option>`}</select>
          <button class="btn ghost" type="button" id="do-replay" ${runs.length ? '' : 'disabled'}>${t('sf.replay.do')}</button></div></section>
      </div>
      <details class="log"><summary>${t('sf.log', { n: audit.entries.length })}</summary>
        <div class="tablewrap"><table class="audit"><thead><tr><th>${t('th.time')}</th><th>${t('th.who')}</th><th>${t('th.what')}</th><th>${t('th.hash')}</th><th>${t('th.detail')}</th></tr></thead><tbody>
        ${audit.entries.slice(-80).reverse().map(auditRow).join('')}</tbody></table></div></details>`;
    $('#do-stopdemo').onclick = stopDemo;
    $('#do-verify').onclick = verifyNow;
    $('#do-tamper').onclick = tamperNow;
    $('#do-dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([audit.toJSONL()], { type: 'application/x-ndjson' })); a.download = 'fetch-audit.jsonl'; a.click(); };
    const rp = $('#do-replay');
    if (rp && runs.length) rp.onclick = async () => {
      const f = runs[Number($('#replay-pick').value)];
      const res = await run(f.recipe, f.trigger, C().make(), { dryRun: true, approvals: f.approvals || {} });
      const same = deepEqual(res.actions, f.actions);
      sf.replay = { same, k: same ? 'sf.replay.same' : 'sf.replay.diff', v: { n: res.actions.length } };
      audit.write('replay', { case: f.id, same });
      paintOut('#replay-out', msg(sf.replay), same);
    };
    setBar({ status: t('sf.status'), label: t('sf.next'), on: () => go('result', { scroll: true }) });
  },

  // The case, finished: what Fetch did today, in numbers, then the next case.
  result() {
    const P = S();
    if (!P.ran) return needFirst('live', t('res.need'));
    const k = state.scen;
    const s = stats(k);
    const first = !P.resultSeen;
    P.resultSeen = true;
    const a = agentMed();
    const all = s.cases * a.tok;
    const less = all ? Math.max(0, Math.round((1 - s.tokens / all) * 100)) : 0;
    const agentMs = s.alone * a.ms;
    const pct = (v, of) => (of ? Math.max(1.5, Math.min(100, (v / of) * 100)) : 1.5).toFixed(1) + '%';
    const sf = P.safety;
    // Stop all is one switch for the whole app: a stop tried in either example counts here.
    const stop = sf.stop || Object.values(per).map((x) => x.safety.stop).find(Boolean);
    const chk = (ok, text) => `<li class="${ok ? 'ok' : 'todo'}"><span aria-hidden="true">${ok ? '✓' : '○'}</span> ${text}${ok ? '' : ` · <button class="link" type="button" data-go="safety">${t('res.safe.try')}</button>`}</li>`;
    $('#stage').innerHTML = `${stageHead(t('res.h2.' + k))}
      <dl class="tiles">
        ${tile(0, t('res.cases.' + k), s.cases)}
        ${tile(1, t('res.alone'), s.alone, t('res.alone.sub', { ms: fmtMs(s.ms) }), 'recipe')}
        ${tile(2, t('res.asked', { who: W().whoTo }), s.asked, t('res.asked.sub.' + k), 'wait')}
        ${tile(3, t('res.agent'), s.agent, s.agent ? t('res.agent.sub', { tok: num(s.tokens), usd: usd(s.cost) }) : '', 'agent')}
      </dl>
      <div class="cmps">
        <section class="cmp"><h3 class="h3">${t('res.tok.h')}</h3>
          ${barRow(t('res.tok.fetch'), pct(s.tokens, all), num(s.tokens), 'recipe')}
          ${barRow(t('res.tok.agent'), '100%', '≈ ' + num(all), 'agent')}
          <p class="cmp-big"><b data-to="${less}">${less}</b>% <span>${t('res.tok.less')}</span></p></section>
        <section class="cmp"><h3 class="h3">${t('res.time.h')}</h3>
          ${barRow(t('res.time.fetch', { n: s.alone }), pct(s.ms, agentMs), fmtMs(s.ms), 'recipe')}
          ${barRow(t('res.time.agent', { n: s.alone }), '100%', '≈ ' + num(agentMs / 1000, 1) + ' s', 'agent')}
          <p class="cmp-big">≈ <b data-to="${s.handMin}">${s.handMin}</b> min <span>${t('res.back.h')}</span></p>
          <p class="meta">${t('res.back.sub', { each: HAND_MIN[k], n: s.byRecipe })}</p></section>
      </div>
      <ul class="safe-row" aria-label="${t('res.safe.h')}">
        ${chk(!!stop, stop ? t('res.safe.stop', { ms: fmtMs(stop.v.ms) }) : t('stop') + ': ' + t('res.safe.todo'))}
        ${chk(!!sf.verified, sf.verified ? t('res.safe.audit', { n: num(sf.verifiedN) }) : t('res.safe.audit0') + ': ' + t('res.safe.todo'))}
        ${chk(true, t('res.safe.hostile'))}
      </ul>
      <div class="next-card"><p>${t('res.q.' + k)}</p><button class="btn primary" type="button" id="res-go">${t('res.go.' + k)}</button></div>`;
    $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go, { scroll: true })));
    $('#res-go').onclick = runPrimary;
    setBar({ status: '', label: t('res.go.' + k), on: resultNext });
    renderRail();
    countUp();
    if (first) cheer();
  },

  // Both examples together: big numbers, any task, the judging criteria, the engine.
  final() {
    const ks = Object.keys(per).filter((k) => per[k].ran);
    const ss = ks.map(stats);
    const sum = (f) => ss.reduce((acc, s) => acc + s[f], 0);
    const cases = sum('cases');
    const alone = sum('alone');
    const tokens = sum('tokens');
    const handMin = sum('handMin');
    const all = cases * agentMed().tok;
    const less = all ? Math.max(0, Math.round((1 - tokens / all) * 100)) : 0;
    const r = state.results?.r;
    const kb = state.results?.k;
    const tried = per.petshop.safety.stop || per.judge.safety.stop;
    const stopMs = tried ? tried.v.ms : kb?.median_ms ?? 1.3;
    const bt = r?.backtest_total || { same: 25, compared: 30 };
    const first = !state.finSeen;
    state.finSeen = true;
    const crit = [['auto', 30, `${cases}/${cases}`], ['use', 25, `≈ ${handMin} min`], ['rel', 20, `${bt.same}/${bt.compared}`], ['eng', 15, '35'], ['demo', 10, '0']];
    const icons = ['📦', '↩️', '🧾', '👋', '📊', '🔍', '📅', '📋'];
    $('#stage').innerHTML = `<div class="fin">
      ${stageHead(t('fin.h2'))}
      <p class="fin-lead">${t('fin.lead')}</p>
      ${ks.length < 2 ? `<p class="meta">${t('fin.only')}</p>` : ''}
      <dl class="tiles">
        ${tile(0, t('fin.t.cases'), cases, t('fin.t.cases.sub', { alone, asked: sum('asked'), agent: sum('agent') }), 'recipe')}
        <div class="tile" style="--i:1"><dt>${t('fin.t.tok')}</dt><dd><b data-to="${less}">${less}</b>%</dd><dd class="n">${t('fin.t.tok.sub', { fetch: num(tokens), all: num(all) })}</dd></div>
        <div class="tile" style="--i:2"><dt>${t('fin.t.back')}</dt><dd>≈ <b data-to="${handMin}">${handMin}</b> min</dd><dd class="n">${t('fin.t.back.sub')}</dd></div>
        <div class="tile" style="--i:3"><dt>${t('fin.t.stop')}</dt><dd><b>${fmtMs(stopMs)}</b></dd><dd class="n">${t(tried ? 'fin.t.stop.here' : 'fin.t.stop.ci')}</dd></div>
      </dl>
      <h3 class="h3">${t('fin.any.h')}</h3>
      <ul class="anytask">${t('fin.any').split('|').map((x, i) => `<li style="--i:${i}"><span aria-hidden="true">${icons[i] || '✨'}</span> ${esc(x)}</li>`).join('')}</ul>
      <h3 class="h3">${t('fin.crit.h')}</h3>
      <ol class="crit">${crit.map(([id, w, big], i) => `<li style="--i:${i}"><span class="wgt">${w}%</span><b class="cname">${t('crit.' + id)}</b><span class="cbig">${big}</span><span class="cp">${t('crit.' + id + '.p')}</span></li>`).join('')}</ol>
      <p class="bonus"><span>${t('fin.bonus')}</span> ${['b1', 'b2', 'b3', 'b4'].map((b) => `<span class="chip c-step">✓ ${t('fin.' + b)}</span>`).join(' ')}</p>
      <h3 class="h3">${t('fin.hood.h')}</h3>
      <ol class="pipe">${t('fin.pipe').split('|').map((x, i) => `<li style="--i:${i}">${esc(x)}</li>`).join('')}</ol>
      <p><button class="link" type="button" id="fin-hood">${t('fin.hood.go')}</button></p>
      <div class="next-card"><p>${t('fin.q')}</p><button class="btn primary" type="button" id="fin-again">${t('fin.again')}</button></div>
    </div>`;
    $('#fin-hood').onclick = showHood;
    $('#fin-again').onclick = runPrimary;
    setBar({ status: '', label: t('fin.again'), on: restart });
    countUp();
    if (first) cheer();
  },
};

// --------------------------------------------------------------- results ----
const agentMed = () => ({ tok: state.results?.a?.median_tokens || 13573, ms: state.results?.a?.median_ms || 14500 });
/** What happened to today's cases in one example: alone, asked first, or the AI agent. */
function stats(k) {
  const P = per[k];
  const f = P.feed || [];
  const alone = f.filter((x) => x.to === 'recipe' && x.status === 'done' && !x.decision);
  const byRecipe = f.filter((x) => x.to === 'recipe').length;
  return {
    cases: f.length, alone: alone.length, ms: alone.reduce((acc, x) => acc + (x.ms || 0), 0),
    asked: f.filter((x) => x.decision || x.status === 'awaiting_approval' || x.held).length,
    agent: f.filter((x) => x.to === 'agent').length, tokens: P.counters?.tokens || 0, cost: P.counters?.cost || 0,
    byRecipe, handMin: byRecipe * HAND_MIN[k],
  };
}
const tile = (i, label, n, sub = '', cls = '') => `<div class="tile ${cls}" style="--i:${i}"><dt>${label}</dt><dd><b data-to="${n}">${n}</b></dd>${sub ? `<dd class="n">${sub}</dd>` : ''}</div>`;
const barRow = (label, w, value, cls) => `<div class="barrow ${cls}"><span class="bl">${label}</span><span class="bar"><i style="--w:${w}"></i></span><b>${value}</b></div>`;
async function resultNext() {
  if (state.scen === 'petshop') { await setScen('judge'); scrollToFlow(); }
  else go('final', { scroll: true });
}
/** Back to the very beginning: both examples as new, from the first step. */
async function restart() {
  if (state.running) return;
  if (kill.engaged) resume({ quiet: true });
  for (const k of Object.keys(per)) { per[k] = fresh(); introSeen[k] = false; }
  seen.clear();
  state.finSeen = false;
  await setScen('petshop');
  scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
}
function showHood() {
  const h = $('.hood');
  scrollTo({ top: Math.max(0, h.getBoundingClientRect().top + scrollY - headerH() - 12), behavior: reduced() ? 'auto' : 'smooth' });
  h.classList.remove('lit');
  void h.offsetWidth;
  h.classList.add('lit');
}

// --------------------------------------------------------------- effects ----
// A celebration when a case finishes (and a small one when Fetch learns a
// task or a recipe turns on): tennis balls and paws fall over the app, Fetchy
// hops, the numbers count up and the bars fill. Reduced motion skips all of
// it and shows the final numbers.
function cheer({ small = false } = {}) {
  if (reduced()) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  const kinds = ['ball', 'paw', 'ball', 'spark'];
  box.innerHTML = Array.from({ length: small ? 12 : 30 }, (_, i) => {
    const k = kinds[i % kinds.length];
    const style = `--x:${Math.round(Math.random() * 100)}%;--dx:${Math.round((Math.random() - 0.5) * 180)}px;--d:${(Math.random() * 0.6).toFixed(2)}s;--r:${Math.round((Math.random() - 0.5) * 720)}deg;--s:${(0.7 + Math.random() * 0.7).toFixed(2)}`;
    return `<i class="${k}" style="${style}">${k === 'paw' ? '🐾' : k === 'spark' ? '✦' : ''}</i>`;
  }).join('');
  $('#flow').appendChild(box);
  setTimeout(() => box.remove(), 3600);
  document.body.classList.remove('party');
  void document.body.offsetWidth;
  document.body.classList.add('party');
  setTimeout(() => document.body.classList.remove('party'), 2600);
}
function countUp(root = $('#stage')) {
  $$('[data-to]', root).forEach((el) => {
    const to = Number(el.dataset.to);
    if (reduced() || !to) { el.textContent = num(to); return; }
    const t0 = performance.now();
    const step = (ts) => {
      const p = Math.min(1, (ts - t0) / 1100);
      el.textContent = num(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  requestAnimationFrame(() => requestAnimationFrame(() => $$('.bar i', root).forEach((b) => b.classList.add('go'))));
}

/** A stored message: a key and its values, rendered in the current language. */
const msg = (o) => (o && o.k ? t(o.k, { ...o.v, ...(o.v?.ms != null ? { ms: fmtMs(o.v.ms) } : {}) }) : '');
function paintOut(sel, text, ok) {
  const el = $(sel);
  if (!el) return;
  el.className = 'out ' + (ok ? 'ok' : 'bad');
  el.textContent = text;
}
function lessonTabs() {
  if (C().lessons.length < 2) return '';
  return `<div class="tabs" role="group" aria-label="${t('tabs.label')}"><span class="tabs-k">${t('tabs.known')}</span>${C().lessons.map((l, i) => `<button type="button" data-lesson="${i}" aria-pressed="${i === S().lesson}">${esc(tr(l.title))}${S().L[l.key]?.enabled ? ` <span class="on">✓ ${t('tabs.on')}</span>` : ''}</button>`).join('')}</div>`;
}
function needFirst(stage, text) {
  $('#stage').innerHTML = `${stageHead(t('stage.' + state.stage))}<p class="empty">${esc(text)}</p>`;
  setBar({ status: '', label: t('need.go', { s: t('stage.' + stage) }), on: () => go(stage, { scroll: true }) });
}

// ---------------------------------------------------------------- teach ----
function stepTaught(s) {
  const args = Object.values(s.args).map((v) => (typeof v === 'object' ? '…' : String(v))).join(', ');
  return `<li class="fresh"><span class="tool">${esc(toolLabel(s.tool))}</span> <code>${esc(s.tool)}(${esc(short(args, 56))})</code><span class="meta res">→ ${esc(short(s.output, 100))}</span></li>`;
}
function barTeach() {
  const st = LS();
  if (state.recording != null) return setBar({ status: '', label: t('teach.recording', { n: state.recording }), disabled: true, busy: true });
  if (st?.shown) return setBar({ status: t('teach.recorded', { n: st.recording.steps.length }), label: t('teach.next'), on: compileNow });
  setBar({ status: '', label: t('teach.do'), on: doTeach });
}
async function doTeach() {
  const L = lesson();
  const P = S();
  const prev = LS();
  const prevOn = prev?.recipe?.enabled;
  if (prev?.recipe) prev.recipe.enabled = false;
  P.L[L.key] = { recording: null, draft: null, answered: new Set(), recipe: null, bt: null, enabled: false, compileMs: 0, shown: false, flow: {} };
  const st = P.L[L.key];
  const rec = new Recorder(C().make(), L.trigger, { taughtBy: C().taughtBy });
  state.recording = 0;
  VIEWS.teach();
  $('#teach-empty')?.remove();
  $('#recbar').hidden = false;
  $('#rectext').textContent = t('teach.recording', { n: 0 });
  const act0 = rec.act.bind(rec);
  rec.act = async (tool, args) => {
    // Stop all ends the lesson before the next click: nothing half-taught is kept.
    if (kill.engaged) throw Object.assign(new Error('Stopped by Stop all'), { name: 'Halted' });
    const out = await act0(tool, args);
    state.recording += 1;
    const ol = $('#teach-steps');
    if (ol) ol.insertAdjacentHTML('beforeend', stepTaught(rec.steps.at(-1)));
    const rt = $('#rectext');
    if (rt) rt.textContent = t('teach.recording', { n: state.recording });
    if (state.stage === 'teach') barTeach();
    await sleep(reduced() ? 0 : 700);
    return out;
  };
  try {
    st.recording = await L.teach(rec);
  } catch (e) {
    state.recording = null;
    if (e.name !== 'Halted') throw e;
    P.L[L.key] = prev;
    if (prev?.recipe) prev.recipe.enabled = prevOn;
    audit.write('taught', { lesson: L.key, stopped: true, steps: rec.steps.length, by: C().taughtBy });
    if (state.stage === 'teach' && S() === P) VIEWS.teach();
    return;
  }
  state.recording = null;
  st.shown = true;
  st.flow.teach = true;
  audit.write('taught', { lesson: L.key, steps: st.recording.steps.length, by: C().taughtBy });
  if (state.stage === 'teach') { VIEWS.teach(); renderRail(); cheer({ small: true }); }
}
function compileNow() {
  const st = LS();
  const t1 = now();
  st.draft = compile(st.recording, C().make());
  st.compileMs = now() - t1;
  st.answered = new Set();
  st.recipe = null;
  audit.write('compile', { lesson: lesson().key, steps: st.draft.steps.length, questions: st.draft.ambiguities.length, ms: +st.compileMs.toFixed(3), tokens: 0 });
  go('recipe', { scroll: true });
}

// --------------------------------------------------------------- recipe ----
function chip(b, review) {
  if (review) return `<span class="chip c-review"><span aria-hidden="true">?</span> ${t('recipe.review')}</span> `;
  if (b.kind === 'ref') {
    const trig = b.ref.startsWith('trigger');
    const n = trig ? '' : ' ' + (Number(b.ref.match(/^step(\d+)/)[1]) + 1);
    const rest = b.ref.replace(/^trigger\.|^step\d+\.?/, '') || '…';
    return `<span class="chip c-${trig ? 'trigger' : 'step'}" title="${esc(b.ref)}"><span aria-hidden="true">${trig ? '⚡' : '↳'}</span> ${trig ? t('chip.message') : t('chip.step') + n}</span> <code>${esc(rest)}</code>`;
  }
  if (b.kind === 'formula') return `<span class="chip c-formula"><span aria-hidden="true">ƒ</span> ${t('chip.formula')}</span> <code>${esc(b.fn === 'mul' ? `${b.ref} × ${b.k}` : `${b.ref} + ${b.k}`)}</code>`;
  if (b.kind === 'template') return `<span class="chip c-template"><span aria-hidden="true">✉</span> ${t('chip.template')}</span> <span class="tpl">${esc(tr(b.template)).replace(/\{([^}]+)\}/g, '<b>{$1}</b>')}</span>`;
  return `<span class="chip c-const"><span aria-hidden="true">▪</span> ${t('chip.const')}</span> <code>${esc(short(b.value, 60))}</code>`;
}
function stepCard(s, i, editable) {
  const st = LS();
  const pend = new Set(st.draft.ambiguities.filter((a) => !st.answered.has(a.id) && a.step === i).map((a) => a.arg));
  const p = s.policy || { mode: 'never' };
  const rules = (s.irreversible ? ['always', 'when'] : ['never', 'always', 'when']).map((m) => `<option value="${m}" ${p.mode === m ? 'selected' : ''}>${t('rule.' + m)}</option>`).join('');
  return `<li><div class="stephead"><span class="tool">${esc(toolLabel(s.tool))}</span>${s.irreversible ? ` <span class="chip c-money">${t('recipe.final')}</span>` : ''}</div>
    <dl class="args">${Object.entries(s.args).map(([k, a]) => `<dt>${esc(k)}</dt><dd>${pend.has(k) ? chip(a.binding, true) : ''}${chip(a.binding)}</dd>`).join('')}</dl>
    <div class="policy">${editable ? `<label>${t('recipe.ask', { who: W().whoTo })} <select data-policy="${i}">${rules}</select></label> ${p.mode === 'when' ? condEditor(p.when, i, 'policy') : ''}` : `<span class="meta">${t('recipe.rulesafter')}</span>`}</div>
    ${s.onlyIf ? `<div class="policy">${t('recipe.onlyif')} ${condEditor(s.onlyIf, i, 'onlyIf')}</div>` : ''}</li>`;
}
function condEditor(c, i, where) {
  const p = condParts(c);
  if (p) return `<span class="cond">${esc(p.pre)} <input type="number" step="any" value="${c.right}" data-num="${i}:${where}" aria-label="${esc(cond(c))}"> ${esc(p.post)}</span>`;
  return `<span class="chip c-trigger">${esc(cond(c))}</span>`;
}
function bindPolicy(st) {
  if (!st.recipe) return;
  const reset = () => { st.bt = null; st.flow.btRun = false; st.flow.backtest = false; st.enabled = false; st.recipe.enabled = false; };
  $$('[data-policy]').forEach((sel) => (sel.onchange = () => {
    if (kill.engaged) { VIEWS.recipe(); return nudgeHalted(); }
    const s = st.recipe.steps[Number(sel.dataset.policy)];
    s.policy = sel.value === 'when' ? { mode: 'when', when: s.policy.when || { left: 'args.' + Object.keys(s.args)[0], op: '>', right: 0 } } : { mode: sel.value };
    audit.write('rule_changed', { recipe: st.recipe.id, step: Number(sel.dataset.policy), policy: s.policy, by: C().taughtBy });
    reset();
    VIEWS.recipe();
  }));
  $$('[data-num]').forEach((inp) => (inp.onchange = () => {
    if (kill.engaged) { VIEWS.recipe(); return nudgeHalted(); }
    const [i, where] = inp.dataset.num.split(':');
    const s = st.recipe.steps[Number(i)];
    const c = where === 'onlyIf' ? s.onlyIf : s.policy.when;
    c.right = Number(inp.value);
    if (where !== 'onlyIf') s.policy.label = null;
    audit.write('rule_changed', { recipe: st.recipe.id, step: Number(i), [where]: c, by: C().taughtBy });
    reset();
  }));
}
function answerText(a, ans) {
  if (a.kind === 'matcher') return ans.matcher?.any?.length ? t('ans.words', { w: ans.matcher.any.slice(0, 4).map((w) => `“${w}”`).join(', ') }) : t('ans.every');
  if (a.kind === 'when') { const c = ans.onlyIf?.[a.step]; return c ? t('ans.when', { c: cond(c) }) : t('ans.always'); }
  const b = ans.args?.[a.id];
  if (b) return b.kind === 'ref' ? refText(b.ref) : b.kind === 'template' ? t('ans.qty') : t('ans.const', { v: JSON.stringify(b.value) });
  return t('ans.keep');
}
/** "step1.total" -> Use "total" from step 2 (Price basket today). */
function refText(ref) {
  const m = ref.match(/^step(\d+)\.?(.*)$/);
  if (m) return t('ans.fromstep', { f: m[2] || '…', n: Number(m[1]) + 1, tool: toolLabel(LS().draft.steps[Number(m[1])]?.tool) });
  return t('ans.frommsg', { f: ref.replace(/^trigger\./, '') });
}
const moneyIn = (s) => String(s).replace(/\$(\d[\d,]*(?:\.\d+)?)/g, (_, n) => usd(Number(n.replace(/,/g, ''))));
/** Backtest reasons, in plain words. */
function reasonText(x) {
  const w = W();
  let m;
  if ((m = x.match(/^(\w+)\.(\w+): person (.+), recipe (.+)$/))) return t('rs.args', { tool: toolLabel(m[1]), arg: t('arg.' + m[2]) === 'arg.' + m[2] ? m[2] : t('arg.' + m[2]), a: moneyIn(m[3]), b: moneyIn(m[4]), owner: w.who });
  if ((m = x.match(/^(\w+)\.(\w+): the reply states (.+), the recipe states (.+)$/))) return t('rs.text', { tool: toolLabel(m[1]), a: moneyIn(m[3]), b: moneyIn(m[4]), ownerOf: w.ownerOf });
  if ((m = x.match(/^the person did (\w+); the recipe skipped it( \(its condition was not met\))?$/))) return t(m[2] ? 'rs.skipcond' : 'rs.skip', { tool: toolLabel(m[1]), owner: w.who });
  if ((m = x.match(/^the recipe would also do (\w+); the person did not$/))) return t('rs.extra', { tool: toolLabel(m[1]), owner: w.who });
  return tr(x);
}
function answer(ids) {
  const st = LS();
  ids.forEach((id) => st.answered.add(id));
  if (st.draft.ambiguities.every((a) => st.answered.has(a.id))) {
    st.recipe = resolve(st.draft, lesson().answers);
    st.recipe.enabled = false;
    st.flow.recipe = true;
    audit.write('recipe_ready', { recipe: st.recipe.id, answered: st.answered.size, by: C().taughtBy, tokens: 0 });
    renderRail();
  }
  VIEWS.recipe();
}

// ------------------------------------------------------------- backtest ----
function btView(bt, cases) {
  const pct = (bt.same / bt.compared) * 100;
  const rows = bt.rows.map((r) => {
    const c = cases.find((x) => x.id === r.id) || {};
    const label = c.month ? `${esc(r.id)}<span class="meta">${esc(monthName(c.month))}</span>` : esc(r.id);
    const what = c.trigger?.repo ? `<code>${esc(c.trigger.repo)}</code>` : esc(tr(c.trigger?.text || ''));
    const v = r.verdict === 'same' ? `<span class="v v-same">${t('bt.same')}</span>` : r.verdict === 'not_matched' ? `<span class="v v-nm">${t('bt.notmatched')}</span>` : `<span class="v v-diff">${t('bt.diff')}</span>`;
    const why = r.reasons.map((x) => `<span class="reason">${esc(reasonText(x))}</span>`).join('');
    const ask = (r.paused || []).map((x) => { const [tool, ...rest] = x.split(': '); return `<span class="reason ask">${esc(t('bt.ask', { why: `${toolLabel(tool)}: ${tr(rest.join(': '))}` }))}</span>`; }).join('');
    const note = r.note ? `<span class="note">${esc(t('bt.note', { Owner: W().Owner, ownerOf: W().ownerOf, note: tr(r.note) }))}</span>` : '';
    return `<tr class="${r.verdict}"><td class="case">${label}</td><td>${what}</td><td>${v}${why}${ask}${note}</td></tr>`;
  }).join('');
  return `<p class="score"><b class="huge">${t('bt.scoreShort', { same: bt.same, n: bt.compared })}</b> <span>${esc(t('bt.score', { same: bt.same, n: bt.compared, unit: W().unit, owner: W().who }))}</span></p>
    <div class="bar" role="img" aria-label="${esc(t('bt.scoreShort', { same: bt.same, n: bt.compared }))}"><span style="width:${pct}%"></span></div>
    <div class="tablewrap"><table class="bt-table"><thead><tr><th>${t('bt.case')}</th><th>${t('bt.msg')}</th><th>${t('bt.result')}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
async function runBacktest() {
  const st = LS();
  st.bt = await backtest({ ...st.recipe, enabled: true }, C().history(st.recipe.id), C().histTb);
  st.flow.btRun = true;
  audit.write('backtest', { recipe: st.recipe.id, compared: st.bt.compared, same: st.bt.same, different: st.bt.different, tokens: 0 });
  VIEWS.backtest();
}
function turnOn() {
  const st = LS();
  st.enabled = true;
  st.recipe.enabled = true;
  st.flow.backtest = true;
  audit.write('recipe_on', { recipe: st.recipe.id, by: C().taughtBy });
  renderRail();
  VIEWS.backtest();
  cheer({ small: true });
}

// ----------------------------------------------------------------- live ----
function countersHtml(c) {
  return `<dl class="counters" aria-live="polite"><div><dt>${t('c.cases')}</dt><dd>${c.cases}</dd></div><div><dt>${t('c.recipe')}</dt><dd class="c-recipe">${c.recipe}</dd></div><div><dt>${t('c.wait', { who: W().who })}</dt><dd class="c-wait">${c.waiting}</dd></div><div><dt>${t('c.agent')}</dt><dd class="c-agent">${c.agent}</dd></div><div><dt>${t('c.tokens')}</dt><dd>${num(c.tokens)}</dd></div><div><dt>${t('c.cost')}</dt><dd>${usd(c.cost)}</dd></div></dl>`;
}
const pendingCount = () => S().feed.filter((f) => f.status === 'awaiting_approval' || (f.agent?.pending?.options && !f.decided)).length;
function barLive() {
  if (state.stage !== 'live') return;
  const P = S();
  if (state.running) return setBar({ status: '', label: t('live.running', state.running), disabled: true, busy: true });
  if (!P.ran) return setBar({ status: '', label: t(state.scen === 'judge' ? 'live.runjudge' : 'live.run', { n: C().inbox.length }), on: () => runQueue() });
  const n = pendingCount();
  setBar({ status: n ? `<button class="link" id="jump-pending" type="button">${t('live.pending', { n })}</button>` : t('live.alldone'), label: t('live.next'), on: () => go('safety', { scroll: true }) });
}
function pendingText(p, f) {
  const a = p.args;
  if (p.tool === 'ship_item' && CATALOG[a.sku]) return `${esc(prodName(CATALOG[a.sku].name))} ×${a.qty} (${usd(CATALOG[a.sku].price * a.qty)})`;
  if (p.tool === 'charge_card') {
    const sc = f.state?.scope;
    const chg = sc?.step1?.price_changed ? ` ${t('ap.pricechg', { from: usd(sc.step0.last_total), to: usd(sc.step1.usual_total) })}` : '';
    return `<b>${usd(a.amount)}</b> · ${esc(CUSTOMERS[a.customer_id]?.name || a.customer_id)}.${chg}`;
  }
  if (p.tool === 'flag_to_organizers') return `<code>${esc(a.repo)}</code>`;
  return esc(short(a, 140));
}
function feedItem(f) {
  const cls = f.to === 'agent' ? 'agent' : f.to === 'person' || f.status === 'awaiting_approval' ? 'wait' : f.status === 'halted' ? 'halt' : 'recipe';
  const w = W();
  const label = f.to === 'agent' ? t('f.agent') : f.to === 'person' ? t('f.held', { who: w.who }) : { awaiting_approval: t('f.waiting', { who: w.who }), halted: t('f.stopped'), rejected: t('f.skipped', { by: w.by }), running: t('f.running'), done: t('f.recipe') }[f.status] || t('f.recipe');
  const timing = f.to === 'agent' ? (f.agent?.tokens ? t('f.recorded', { t: num(f.agent.tokens) }) : '') : f.ms != null ? `${fmtMs(f.ms)} · 0 tokens${f.status === 'done' ? ' · ' + t('f.done') : ''}` : '';
  let h = `<li class="item ${cls}" id="f-${f.id}"><div class="itemhead"><span class="t">${esc(f.time)}</span> <span class="route ${cls}">${label}</span>${f.recipe ? ` <span class="meta">${esc(tr(f.recipe.name).split(':')[0])}</span>` : ''}<span class="timing">${timing}</span></div>
    ${triggerView(f.trigger, { compact: true })}`;
  if (f.plan) h += `<details class="plan"><summary>${t('f.plan', { n: f.plan.filter((p) => !p.skip).length })}${f.plan.some((p) => p.wait) ? t('f.plan.wait', { who: w.who }) : ''}</summary><ol>${f.plan.map((p) => `<li>${esc(p.label)}${p.wait ? ` <span class="chip c-wait">${t('f.plan.waitchip')}</span>` : ''}${p.skip ? ` <span class="meta">${t('f.plan.skip')}</span>` : ''}</li>`).join('')}</ol></details>`;
  if (f.status === 'awaiting_approval') h += approvalCard(f);
  if (f.decision) h += `<p class="okmsg">${esc(t('ap.done.' + f.decision.kind, { by: w.by }))} · ${esc(f.decision.time)} · ${t('ap.logged')} #${esc(f.decision.hash)}</p>`;
  if (f.halt != null) h += `<p class="haltmsg">${esc(t('f.halt', { ms: fmtMs(f.halt), n: f.actions.length }))}</p>`;
  for (const r of f.replies || []) h += typeof r === 'string' ? `<div class="bubble out">${esc(tr(r))}</div>` : judgeCard(r);
  if (f.held) h += `<div class="approve held"><p>${t('f.held.p', { who: esc(w.who) })}</p><ul class="heldlist">${f.held.findings.filter((x) => x.severity !== 'info').slice(0, 3).map((x) => `<li>${esc(tr(x.finding).split('. ')[0])}: <code>${esc(short(x.evidence, 80))}</code></li>`).join('')}</ul></div>`;
  if (f.agent) h += agentView(f);
  return h + '</li>';
}
function approvalCard(f) {
  const nums = Object.entries(f.pending.args).filter(([, v]) => typeof v === 'number');
  return `<div class="approve" tabindex="0" data-card="${f.id}" aria-label="${t('ap.label')}">
    <p><b>${t('ap.needs')}</b> ${esc(toolLabel(f.pending.tool))}: ${pendingText(f.pending, f)}</p>
    <p class="why">${esc(t('ap.because', { why: tr(f.waitWhy) }))}</p>
    <div class="edit" id="edit-${f.id}" hidden>${nums.map(([k, v]) => `<label>${esc(k)} <input type="number" step="any" value="${v}" data-edit="${esc(k)}"></label>`).join(' ') || `<span class="meta">${t('ap.noedit')}</span>`}</div>
    <div class="row"><button class="btn" type="button" data-act="approve" data-id="${f.id}">${t('ap.approve')}</button><button class="btn ghost" type="button" data-act="edit" data-id="${f.id}">${t('ap.edit')}</button><button class="btn ghost" type="button" data-act="skip" data-id="${f.id}">${t('ap.skip')}</button><span class="meta">${t('ap.keys')}</span></div></div>`;
}
function agentView(f) {
  const a = f.agent;
  if (a.off) return `<div class="agentbox"><p class="meta">${t('ag.norun')}</p></div>`;
  if (a.error) return `<div class="agentbox"><p class="meta">${esc(tr(a.error))}</p></div>`;
  let h = `<div class="agentbox"><p class="handoff">${t('ag.handoff')}</p><p class="meta"><span class="label-rec">${t(a.scripted ? 'ag.scripted' : 'ag.recorded')}</span> ${a.scripted ? t('ag.meta.scripted') : esc(t('ag.meta', { model: a.model, t: num(a.tokens), s: num(a.recordedMs / 1000, 1) }))}</p>`;
  for (const ev of a.events) {
    if (ev.kind === 'blocked') h += `<p class="haltmsg">${esc(t('ag.blocked', { what: tr(ev.data.what), rule: tr(ev.data.rule) }))}</p>`;
    else if (ev.kind === 'tool_call' && ev.data.tool === 'send_reply') h += `<div class="bubble out"><span class="from">${t('ag.reply')}</span>${replyHtml(tr(ev.data.args.text))}</div>`;
    else if (ev.kind === 'tool_call' && ev.data.tool === 'ask_judge') h += `<p class="ask"><b>${t('ag.asks')}</b> ${esc(tr(ev.data.args.question))}</p>`;
  }
  const opts = a.pending?.options;
  if (opts && !f.decided) h += `<p><b>${t('ag.intro.' + state.scen)}</b></p><div class="options">${opts.map((o) => `<div class="option"><div class="cost">${usd(o.cost)}</div><b>${esc(tr(o.label))}</b>${o.actions.map((x) => `<span class="reason">${esc(tr(x.text))}</span>`).join('')}<button class="btn small" type="button" data-choose="${f.id}:${o.id}">${t('ag.choose', { id: o.id })}</button></div>`).join('')}</div><p class="meta">${t('ag.priced')}</p>`;
  if (f.decided) h += `<p class="okmsg">${esc(t('ag.chose', { Owner: W().Owner, id: f.decided.option.id, label: tr(f.decided.option.label), cost: usd(f.decided.option.cost) }))}</p><div class="bubble out">${esc(tr(f.decided.reply))}</div>`;
  if (!opts && state.scen === 'judge') h += `<p class="meta">${t('ag.waitjudge')}</p>`;
  return h + '</div>';
}
function bindFeed() {
  $$('[data-act]').forEach((b) => (b.onclick = () => act(b.dataset.id, b.dataset.act)));
  $$('[data-card]').forEach((c) => (c.onkeydown = (e) => { const k = { a: 'approve', e: 'edit', s: 'skip' }[e.key.toLowerCase()]; if (k && !e.shiftKey && !e.target.matches('input')) { e.preventDefault(); act(c.dataset.card, k); } }));
  $$('[data-choose]').forEach((b) => (b.onclick = () => { const [id, opt] = b.dataset.choose.split(':'); choose(id, opt); }));
}
async function choose(id, opt) {
  if (kill.engaged) return nudgeHalted();
  const f = S().feed.find((x) => x.id === id);
  if (!f?.agent?.pending || f.decided) return;
  f.decided = await executeOption(S().toolbox, f.agent.pending, opt, { audit, by: C().taughtBy });
  refresh(id);
}
function refresh(id) {
  const f = S().feed.find((x) => x.id === id);
  const el = $('#f-' + id);
  if (el) { const spot = el.classList.contains('spot'); el.outerHTML = feedItem(f); if (spot) $('#f-' + id)?.classList.add('spot'); }
  const c = $('.counters');
  if (c) c.outerHTML = countersHtml(S().counters);
  bindFeed();
  barLive();
}
async function act(id, what) {
  if (kill.engaged) return nudgeHalted();
  const f = S().feed.find((x) => x.id === id);
  if (!f || f.status !== 'awaiting_approval') return;
  if (what === 'edit') { const e = $('#edit-' + id); e.hidden = !e.hidden; e.querySelector('input')?.focus(); return; }
  const overrides = {};
  $$(`#edit-${id} [data-edit]`).forEach((i) => { if (Number(i.value) !== f.pending.args[i.dataset.edit]) overrides[i.dataset.edit] = Number(i.value); });
  const decision = what === 'approve' ? 'approved' : 'skipped';
  const approvals = { ...(f.approvals || {}), [f.at]: decision };
  const out = await run(f.recipe, null, S().toolbox, { audit, kill, resumeFrom: f.state, approvals, overrides: Object.keys(overrides).length ? { [f.at]: overrides } : undefined, approver: C().taughtBy });
  f.approvals = approvals;
  const last = audit.entries.at(-1);
  S().counters.waiting -= 1;
  if (out.status === 'done') S().counters.recipe += 1;
  const kind = what === 'approve' ? (Object.keys(overrides).length ? 'edited' : 'approved') : 'skipped';
  Object.assign(f, { status: out.status, ms: f.ms + out.ms, actions: out.actions, decision: { kind, time: clock(), hash: last.hash.slice(0, 6) }, replies: outbox(f.mark), state: out.state, at: out.at, pending: out.pending, waitWhy: out.why });
  refresh(id);
}
function outbox(mark) {
  const db = S().toolbox.ctx.db;
  return state.scen === 'petshop' ? db.outbox.slice(mark).map((o) => o.text) : db.cards.slice(mark);
}

// Intent preview: a dry run lists what Fetch will do, and which step will wait.
async function plan(recipe, trigger) {
  const all = Object.fromEntries(recipe.steps.map((_, i) => [i, 'approved']));
  const dry = await run(recipe, trigger, C().make(), { dryRun: true, approvals: all });
  const firstStop = await run(recipe, trigger, C().make(), { dryRun: true });
  const did = new Set(dry.actions.map((a) => a.tool));
  return recipe.steps.map((s, i) => ({ label: toolLabel(s.tool), skip: !did.has(s.tool), wait: firstStop.status === 'awaiting_approval' && firstStop.at === i }));
}

async function runQueue() {
  if (state.running) return;
  if (kill.engaged) { showHalted(); $('#resume').focus(); return; }
  const P = S();
  P.toolbox = C().make();
  P.feed = [];
  P.counters = { cases: 0, recipe: 0, waiting: 0, agent: 0, tokens: 0, cost: 0 };
  state.running = { i: 0, n: C().inbox.length };
  if (state.stage !== 'live') go('live'); else VIEWS.live();
  const paint = () => {
    const fe = $('#feed');
    if (!fe || state.stage !== 'live') return;
    fe.innerHTML = P.feed.map(feedItem).join('');
    const c = $('.counters');
    if (c) c.outerHTML = countersHtml(P.counters);
    bindFeed();
    barLive();
  };
  for (const m of C().inbox) {
    if (kill.engaged) break;
    state.running.i += 1;
    const r = route(m.trigger, recipes(), { escalate: C().escalate });
    audit.write('route', { case: m.id, to: r.recipe ? r.recipe.id : r.to, why: r.why });
    const db = P.toolbox.ctx.db;
    const mark = state.scen === 'petshop' ? db.outbox.length : db.cards.length;
    const f = { id: m.id, time: clock(), trigger: m.trigger, to: r.recipe ? 'recipe' : r.to, recipe: r.recipe, mark, why: r.why };
    P.feed.push(f);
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
      if (out.status === 'halted') { state.lastHalt = out.haltLatencyMs; break; }
    } else if (r.to === 'person') {
      P.counters.waiting += 1;
      f.held = r;
    } else {
      P.counters.agent += 1;
      f.agent = await agentCase(m);
      if (f.agent.tokens) { P.counters.tokens += f.agent.tokens; P.counters.cost += f.agent.cost || 0; }
    }
    paint();
    await sleep(reduced() ? 0 : 650);
  }
  state.running = null;
  P.ran = true;
  if (state.stage === 'live') { VIEWS.live(); renderRail(); }
  if (kill.engaged) showHalted();
}

async function agentCase(m) {
  if (!state.agentRuns) { try { state.agentRuns = await (await fetch('web/agent_runs.json')).json(); } catch { state.agentRuns = {}; } }
  const rec = state.agentRuns[`${state.scen}_${m.id}`];
  if (!rec) return { off: true };
  const start = audit.entries.length;
  try {
    const res = await runAgent({ llm: replayer(rec), model: rec.model, system: C().system, toolbox: S().toolbox, prompt: rec.prompt, audit, kill });
    const u = rec.turns.reduce((acc, x) => ({ i: acc.i + (x.response.usage?.input_tokens || 0), o: acc.o + (x.response.usage?.output_tokens || 0) }), { i: 0, o: 0 });
    return { model: rec.model, scripted: !!rec.scripted, tokens: rec.tokens ?? res.tokens, cost: (u.i * 4 + u.o * 20) / 1e6, recordedMs: rec.ms ?? 0, events: audit.entries.slice(start), pending: S().toolbox.ctx.pendingOptions, final: res.final };
  } catch (e) {
    return { error: e.name === 'Halted' ? 'Stopped by Stop all.' : String(e.message || e) };
  }
}

// --------------------------------------------------------------- safety ----
function auditRow(e) {
  const d = e.data || {};
  const who = d.by === 'agent' ? t('who.agent') : d.by ? t('who.you') : t('who.recipe');
  const k = { tool_call: 'call', tool_result: 'result', approval: d.decision, approval_requested: 'waits', blocked: 'blocked', route: 'route' }[e.kind] || e.kind;
  const subject = { tool_call: d.tool, tool_result: d.tool, approval: d.tool, approval_requested: d.tool, blocked: d.what, route: d.case }[e.kind];
  const verb = t('log.' + k) === 'log.' + k ? k.replace(/_/g, ' ') : t('log.' + k);
  const what = subject ? `${verb} ${d.tool && subject === d.tool ? toolLabel(subject) : subject}` : verb;
  const detail = (d.why && tr(d.why)) || d.rule || d.summary || (d.args ? short(d.args, 70) : '') || (d.latency_ms != null ? d.latency_ms + ' ms' : '') || (d.recipe || '');
  return `<tr><td class="num">${esc(e.ts.slice(11, 19))}</td><td>${esc(who)}</td><td>${esc(what)}</td><td><code>${esc(e.hash.slice(0, 8))}</code></td><td>${esc(short(detail, 90))}</td></tr>`;
}
function verifyNow() {
  const r = verify(audit.entries);
  const sf = S().safety;
  sf.audit = r.ok ? { ok: true, k: 'sf.verify.ok', v: { n: audit.entries.length } } : { ok: false, k: 'sf.verify.bad', v: { at: r.at, why: r.why } };
  if (r.ok) { sf.verified = true; sf.verifiedN = audit.entries.length; }
  paintOut('#verify-out', msg(sf.audit), r.ok);
  renderRail();
}
function tamperNow() {
  const copy = structuredClone(audit.entries);
  copy[2].data = { ...copy[2].data, edited: 'someone changed this' };
  const r = verify(copy);
  const sf = S().safety;
  sf.audit = { ok: true, k: 'sf.tamper.ok', v: { at: r.at } };
  paintOut('#verify-out', msg(sf.audit), true);
}
/** Runs one case in slow motion and presses Stop all in the middle of a call. */
async function stopDemo() {
  if (state.running) return;
  if (kill.engaged) resume({ quiet: true });
  paintOut('#stop-out', t('sf.stop.running'), true);
  $('#stop-out').className = 'out';
  const m = C().inbox.find((x) => x.id === C().stopCase);
  const r = route(m.trigger, recipes(), { escalate: C().escalate });
  if (!r.recipe) return paintOut('#stop-out', t('hero.off'), false);
  state.inflight += 1;
  const p = run(r.recipe, m.trigger, C().make({ latencyMs: 300 }), { audit, kill });
  await sleep(800);
  stopAll({ demo: true });
  const res = await p;
  state.inflight -= 1;
  state.lastHalt = res.haltLatencyMs;
  showHalted();
  S().safety.stop = { k: 'sf.stop.ok', v: { ms: res.haltLatencyMs ?? 0, n: res.actions.length } };
  paintOut('#stop-out', msg(S().safety.stop), true);
  renderNumbers();
}
function showHalted() {
  const ms = state.lastHalt;
  $('#halted-text').textContent = ms != null ? t('halted.ms', { ms: fmtMs(ms) }) : t('halted.plain');
  $('#halted').hidden = false;
}
/** A click on the frozen app: point at Resume instead of doing anything. */
function nudgeHalted() {
  const h = $('#halted');
  h.classList.remove('nudge');
  void h.offsetWidth;
  h.classList.add('nudge');
  $('#resume').focus({ preventScroll: true });
}
// Stop all freezes the whole app: runs in flight halt at the next call, a
// lesson being taught is dropped, the guided demo ends, and every button in
// the app does nothing until Resume.
function stopAll({ demo = false } = {}) {
  if (kill.engaged) return nudgeHalted();
  state.lastHalt = null;
  kill.engage('Stop all pressed');
  audit.write('kill_switch', { engaged: true, by: 'person', runs_in_flight: state.inflight });
  if (tour.on && !demo) endTour();
  document.body.classList.add('is-halted');
  $('#stop').setAttribute('aria-pressed', 'true');
  $('#primary').disabled = true;
  showHalted();
  if (!demo) narrate();
}
function resume({ quiet = false } = {}) {
  if (!kill.engaged) return;
  kill.resume();
  audit.write('kill_switch', { engaged: false, by: 'person' });
  $('#halted').hidden = true;
  document.body.classList.remove('is-halted');
  $('#stop').setAttribute('aria-pressed', 'false');
  if (quiet) said = [LANG, state.scen, state.stage, guideKeys().at(-1)].join('|');
  else narrate({ force: true, pre: ['g.resumed'] });
  if (state.stage === 'safety') {
    renderRail();
    setBar({ status: t('sf.status'), label: t('sf.next'), on: () => go('result', { scroll: true }) });
  } else go(state.stage);
}

// ----------------------------------------------------------------- tour ----
// The guided demo: Fetchy says each line, then the highlighted button at the
// bottom of the app is pressed for you. Pause, Next or Exit at any time.
const tour = { on: false, paused: false, skip: false, i: 0 };
async function hold(ms) {
  const t0 = Date.now();
  while (tour.on && !tour.skip && (tour.paused || Date.now() - t0 < ms)) await sleep(100);
}
/** Waits until Fetchy has finished the current lines (or time to read them). */
async function talk(after = 500) {
  if (!tour.on) return;
  const words = lastKeys.map(g).join(' ').split(/\s+/).length;
  if (voice.on) { await voice.idle(45000); while (tour.on && tour.paused) await sleep(100); }
  else await hold(Math.max(2500, words * 330));
  await hold(after);
  tour.skip = false;
}
const until = async (fn, max = 20000) => { const t0 = Date.now(); while (tour.on && !fn() && Date.now() - t0 < max) await sleep(100); };
const say = async (k, sel) => { if (sel) focusEl(sel); speak([k]); await talk(); };
const TOUR = [
  async () => {
    for (const k of Object.keys(per)) { per[k] = fresh(); introSeen[k] = false; }
    seen.clear();
    state.finSeen = false;
    if (state.scen !== 'petshop') await setScen('petshop'); else { await prepare('petshop'); go('teach'); }
    scrollToFlow();
    narrate({ force: true });
    await talk();
  },
  async () => { await press(); await until(() => LS()?.shown); await talk(); },
  async () => { await press(); await talk(); await press(); await talk(); },
  async () => { await press(); await talk(); await press(); focusEl('.bt-table tr.different') || focusEl('.bt-table'); await talk(); await press(); await talk(300); },
  async () => { await press(); await talk(); await press(); await until(() => !state.running && S().ran); await talk(); },
  async () => { await say('g.tour.duck', '#f-M5'); },
  async () => { await say('g.tour.wait', '#f-M4'); await act('M4', 'approve'); await hold(900); },
  async () => { focusEl('#f-M8'); speak(['g.tour.agent']); await hold(5000); focusEl('#f-M7 .agentbox'); await talk(); await choose('M7', 'A'); await hold(1200); },
  async () => { await press(); await talk(300); focusEl('.demos'); await stopDemo(); await hold(2500); resume({ quiet: true }); verifyNow(); await hold(1800); tamperNow(); await hold(1800); },
  async () => { await press(); await talk(800); await press(); await talk(); },
  async () => { await press(); await until(() => LS()?.shown); await hold(600); await press(); await hold(900); await press(); await hold(900); await press(); await hold(900); await press(); await hold(1200); await press(); await hold(900); await press(); await talk(); },
  async () => { await press(); await until(() => !state.running && S().ran); focusEl('#f-S2'); await talk(); },
  async () => { await press(); verifyNow(); await hold(1200); await press(); await talk(800); await press(); await talk(1500); },
];
async function playTour() {
  if (tour.on) return;
  if (kill.engaged) resume({ quiet: true });
  Object.assign(tour, { on: true, paused: false, skip: false, i: 0 });
  document.body.classList.add('touring');
  $('#tour').hidden = false;
  $('#tour-pause').textContent = g('ui.pause');
  for (let i = 0; i < TOUR.length && tour.on; i++) {
    tour.i = i;
    $('#tour-count').textContent = t('tour.count', { i: i + 1, n: TOUR.length });
    $('#tour-progress').style.width = `${((i + 1) / TOUR.length) * 100}%`;
    tour.skip = false;
    await TOUR[i]().catch((e) => console.warn('tour step', i + 1, e));
  }
  endTour();
}
function endTour() {
  if (!tour.on) return;
  tour.on = false;
  $('#tour').hidden = true;
  document.body.classList.remove('touring');
  $$('.spot').forEach((x) => x.classList.remove('spot'));
}

// --------------------------------------------------------------- events ----
// While stopped, nothing inside the app window can be pressed.
document.addEventListener('click', (e) => {
  if (!kill.engaged || !e.target.closest('#flow')) return;
  if (!e.target.closest('button, select, input, a, summary')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  nudgeHalted();
}, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.stage) go(b.dataset.stage);
  else if (b.dataset.lesson) { if (state.recording == null) { S().lesson = Number(b.dataset.lesson); go(state.stage); } }
  else if (b.dataset.scen && b.dataset.scen !== state.scen) setScen(b.dataset.scen);
  else if (b.dataset.lang) switchLang(b.dataset.lang);
});
document.addEventListener('keydown', (e) => {
  if (e.shiftKey && e.key.toLowerCase() === 's' && !e.target.matches('input, select, textarea')) { e.preventDefault(); stopAll(); }
  if (tour.on && e.key === 'Escape') { endTour(); voice.stop(); }
  if (tour.on && e.key === 'ArrowRight' && !e.target.matches('input, select, textarea')) { tour.skip = true; voice.stop(); }
});
$('#stop').onclick = () => stopAll();
$('#resume').onclick = () => resume();
$('#again').onclick = () => speak(lastKeys);
$('#play').onclick = playTour;
$('#primary').onclick = runPrimary;
$('#tour-exit').onclick = () => { endTour(); voice.stop(); };
$('#tour-next').onclick = () => { tour.skip = true; voice.stop(); };
$('#tour-pause').onclick = (e) => {
  tour.paused = !tour.paused;
  e.target.textContent = g(tour.paused ? 'ui.resume' : 'ui.pause');
  if (tour.paused) voice.stop(); else speak(lastKeys);
};
$('#sound').onclick = () => { voice.setOn(!voice.on); paintSound(); if (voice.on) speak(lastKeys); };
voice.onNeedTap((show) => { $('#guide-tap').hidden = !show; });

window.fetchDemo = { press, go, setScen, switchLang, runQueue, act, choose, stopDemo, verifyNow, tamperNow, resume, stopAll, focusEl, scrollToFlow, playTour, endTour, speak, narrate, voice, state, per, tour, restart, stats };

(async () => {
  setLang(LANG);
  applyStatic();
  renderShell();
  renderRail();
  await Promise.all([prepare(state.scen), voice.load()]);
  renderNumbers();
  go('teach');
  if (params.get('autoplay') === '1') playTour();
})();
