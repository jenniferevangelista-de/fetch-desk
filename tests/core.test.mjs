import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex } from '../src/core/sha256.js';
import { AuditLog, verify, replay, parseJSONL } from '../src/core/audit.js';
import { KillSwitch } from '../src/core/killswitch.js';
import { compile, resolve, bindArg } from '../src/core/compiler.js';
import { run, renderTemplate, splitSentences, needsApproval } from '../src/core/runtime.js';
import { route } from '../src/core/router.js';
import { parsePath, formatPath, getPath } from '../src/core/util.js';

test('sha256 matches node:crypto, including unicode and long input', () => {
  for (const s of ['', 'abc', 'Paçoca 🐶', 'x'.repeat(1000), JSON.stringify({ a: [1, 2, { b: 'ç' }] })]) {
    assert.equal(sha256Hex(s), createHash('sha256').update(s, 'utf8').digest('hex'));
  }
});

test('audit chain verifies, and any edit, deletion or reorder is caught', () => {
  const log = new AuditLog({ clock: () => '2026-11-20T00:00:00Z' });
  log.write('tool_call', { tool: 'get_order', args: { order_id: '1' } });
  log.write('tool_result', { tool: 'get_order', summary: 'ok' });
  log.write('run_end', { tokens: 0 });
  assert.equal(verify(log.entries).ok, true);
  const round = parseJSONL(log.toJSONL());
  assert.equal(verify(round).ok, true);

  const edited = structuredClone(log.entries);
  edited[1].data.summary = 'changed';
  assert.deepEqual(verify(edited), { ok: false, at: 1, why: 'entry was edited' });

  const dropped = structuredClone(log.entries).filter((_, i) => i !== 1);
  assert.equal(verify(dropped).ok, false);

  const swapped = structuredClone(log.entries);
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  assert.equal(verify(swapped).ok, false);
  assert.match(replay(log.entries)[0], /CALL\s+get_order/);
});

test('paths with dots in keys round-trip', () => {
  const p = formatPath(['files', 'README.md', 0]);
  assert.equal(p, 'files["README.md"][0]');
  assert.deepEqual(parsePath(p), ['files', 'README.md', 0]);
  assert.equal(getPath({ files: { 'README.md': ['x'] } }, p), 'x');
});

test('sentences with a missing value are dropped, never printed as undefined', () => {
  assert.deepEqual(splitSentences('Hi {a.b}. Code {c.code}! Bye.'), ['Hi {a.b}. ', 'Code {c.code}! ', 'Bye.']);
  const t = 'Hi {trigger.name}. Here is {step2.percent}% off: {step2.code}. Bye!';
  assert.equal(renderTemplate(t, { trigger: { name: 'Ana' } }), 'Hi Ana. Bye!');
  assert.equal(renderTemplate(t, { trigger: { name: 'Ana' }, step2: { percent: 10, code: 'X-1' } }), 'Hi Ana. Here is 10% off: X-1. Bye!');
});

// A tiny toolbox for engine-level tests.
function box(log = []) {
  return {
    scenario: 'toy',
    ctx: {},
    tools: {
      lookup: { kind: 'read', args: { id: 'string' }, async run({ id }) { return { id, price: 80, name: 'Bed', eta: '2026-11-22' }; } },
      give: { kind: 'concession', mutates: true, args: { amount: 'number' }, async run({ amount }) { log.push(['give', amount]); return { code: 'G-' + amount }; } },
      say: { kind: 'write', mutates: true, args: { to: 'string', text: 'string' }, async run(a) { log.push(['say', a.text]); return { sent: true }; } },
      slow: { kind: 'read', args: {}, async run() { await new Promise((r) => setTimeout(r, 500)); return { ok: true }; } },
    },
  };
}

async function teachToy() {
  const tb = box();
  const trigger = { kind: 'message', id: 'A1', customer: 'c9', text: 'my bed is late' };
  const o = await tb.tools.lookup.run({ id: 'A1' });
  const g = await tb.tools.give.run({ amount: 8 });
  return {
    scenario: 'toy',
    trigger,
    steps: [
      { tool: 'lookup', args: { id: 'A1' }, output: o },
      { tool: 'give', args: { amount: 8 }, output: g },
      { tool: 'say', args: { to: 'c9', text: `Your Bed arrives Nov 22. Code ${g.code} is for you.` }, output: { sent: true } },
    ],
  };
}

test('compiler traces every argument to its source, by code only', async () => {
  const rec = await teachToy();
  const draft = compile(rec, box());
  const [s0, s1, s2] = draft.steps;
  assert.deepEqual(s0.args.id.binding, { kind: 'ref', ref: 'trigger.id' });
  assert.deepEqual(s1.args.amount.binding, { kind: 'formula', fn: 'mul', ref: 'step0.price', k: 0.1 });
  assert.deepEqual(s2.args.to.binding, { kind: 'ref', ref: 'trigger.customer' });
  assert.equal(s2.args.text.binding.template, 'Your {step0.name} arrives {step0.eta|day}. Code {step1.code} is for you.');
  const kinds = draft.ambiguities.map((a) => a.kind).sort();
  assert.deepEqual(kinds, ['formula-guess', 'matcher', 'when']);
  assert.equal(draft.compiledBy, 'code');
});

test('an unexplained number is a question, not a guess', async () => {
  const rec = { trigger: { kind: 'x', a: 'q' }, steps: [{ tool: 't', args: { n: 37 }, output: {} }] };
  const r = bindArg(rec, 0, 'n', 37);
  assert.deepEqual(r.binding, { kind: 'const', value: 37 });
  assert.equal(r.ambiguity, 'constant');
});

test('approval policy pauses, then resumes exactly where it stopped', async () => {
  const log = [];
  const draft = compile(await teachToy(), box());
  const recipe = resolve(draft, { id: 'toy', name: 'Toy', matcher: { any: ['late'] }, policies: { 1: { mode: 'when', when: { left: 'args.amount', op: '>', right: 5 }, label: 'gifts above $5 need the owner' } }, settled: ['1.amount', '1.when'] });
  const tb = box(log);
  const audit = new AuditLog();
  const first = await run(recipe, { kind: 'message', id: 'B2', customer: 'c1', text: 'late again' }, tb, { audit });
  assert.equal(first.status, 'awaiting_approval');
  assert.equal(first.why, 'gifts above $5 need the owner');
  assert.deepEqual(log, []);
  const second = await run(recipe, null, tb, { audit, resumeFrom: first.state, approvals: { 1: 'approved' } });
  assert.equal(second.status, 'done');
  assert.deepEqual(log.map((l) => l[0]), ['give', 'say']);
  assert.ok(verify(audit.entries).ok);
  assert.ok(audit.entries.some((e) => e.kind === 'approval' && e.data.decision === 'approved'));
});

test('an irreversible step can never be set to "never ask": the engine still asks', () => {
  const charge = { tool: 'charge_card', irreversible: true, policy: { mode: 'never' } };
  assert.equal(needsApproval(charge, {}, {}).need, true);
  assert.equal(needsApproval({ ...charge, policy: undefined }, {}, {}).need, true);
  assert.equal(needsApproval({ ...charge, policy: { mode: 'when' } }, {}, {}).need, true); // a rule with no condition is not a rule
  // A person's condition still works: the same price as last month runs, a changed price asks.
  const when = { ...charge, policy: { mode: 'when', when: { left: 'step1.price_changed', op: 'truthy' }, label: 'price changed' } };
  assert.equal(needsApproval(when, { step1: { price_changed: false } }, {}).need, false);
  assert.equal(needsApproval(when, { step1: { price_changed: true } }, {}).need, true);
  // An ordinary step set to "never ask" just runs.
  assert.equal(needsApproval({ tool: 'send_reply', policy: { mode: 'never' } }, {}, {}).need, false);
});

test('a rejected step stops the run and nothing after it happens', async () => {
  const log = [];
  const recipe = resolve(compile(await teachToy(), box()), { id: 'toy', policies: { 1: { mode: 'always' } } });
  const res = await run(recipe, { kind: 'message', id: 'B2', customer: 'c1' }, box(log), { approvals: { 1: 'rejected' } });
  assert.equal(res.status, 'rejected');
  assert.deepEqual(log, []);
});

test('a run condition skips the step and the reply drops that sentence', async () => {
  const log = [];
  const recipe = resolve(compile(await teachToy(), box()), { id: 'toy', onlyIf: { 1: { left: 'step0.price', op: '>', right: 100 } } });
  const res = await run(recipe, { kind: 'message', id: 'C3', customer: 'c2' }, box(log), {});
  assert.equal(res.status, 'done');
  assert.deepEqual(log, [['say', 'Your Bed arrives Nov 22.']]);
});

test('dry run (backtest) never touches the outside world', async () => {
  const log = [];
  const recipe = resolve(compile(await teachToy(), box()), { id: 'toy' });
  const res = await run(recipe, { kind: 'message', id: 'D4', customer: 'c3' }, box(log), { dryRun: true });
  assert.equal(res.status, 'done');
  assert.deepEqual(log, []);
});

test('kill switch stops a run mid-call, fast, and blocks new runs until a person resumes', async () => {
  const tb = box();
  const recipe = { id: 'slow', steps: [{ tool: 'slow', args: {}, policy: { mode: 'never' } }, { tool: 'say', args: { to: { binding: { kind: 'const', value: 'x' } }, text: { binding: { kind: 'const', value: 'hi' } } }, policy: { mode: 'never' } }] };
  const kill = new KillSwitch();
  const audit = new AuditLog();
  const p = run(recipe, { kind: 'x' }, tb, { kill, audit });
  setTimeout(() => kill.engage('test'), 20);
  const res = await p;
  assert.equal(res.status, 'halted');
  assert.ok(res.haltLatencyMs < 50, `halt took ${res.haltLatencyMs} ms`);
  assert.equal(res.actions.length, 0);
  assert.ok(audit.entries.some((e) => e.kind === 'halt'));
  const again = await run(recipe, { kind: 'x' }, tb, { kill });
  assert.equal(again.status, 'halted');
  kill.resume();
  assert.equal(kill.engaged, false);
});

test('router: escalation words and double matches go to the agent', () => {
  const a = { id: 'a', name: 'A', enabled: true, matcher: { kind: 'message', requires: [], any: ['late'], none: [] } };
  const b = { id: 'b', name: 'B', enabled: true, matcher: { kind: 'message', requires: [], any: ['bed'], none: [] } };
  assert.equal(route({ kind: 'message', text: 'my order is late' }, [a, b]).recipe.id, 'a');
  assert.equal(route({ kind: 'message', text: 'my bed is late' }, [a, b]).to, 'agent');
  assert.equal(route({ kind: 'message', text: 'hello' }, [a, b]).why, 'no recipe matches this case');
  assert.equal(route({ kind: 'message', text: 'late, I want ALL MY MONEY back' }, [a], { escalate: ['all my money'] }).to, 'agent');
  assert.equal(route({ kind: 'message', text: 'late' }, [{ ...a, enabled: false }]).to, 'agent');
});
