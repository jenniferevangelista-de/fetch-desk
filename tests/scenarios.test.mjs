import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as pet from '../src/scenarios/petshop/index.js';
import * as judge from '../src/scenarios/judge/index.js';
import { executeOption } from '../src/scenarios/petshop/decide.js';
import { backtest } from '../src/core/backtest.js';
import { run } from '../src/core/runtime.js';
import { route } from '../src/core/router.js';
import { AuditLog, verify } from '../src/core/audit.js';
import { runAgent, PETSHOP_SYSTEM } from '../src/core/agent.js';
import { checkReply } from '../src/core/guard.js';

const enable = (r) => ({ ...r, enabled: true });

test('pet shop: three lessons compile, every question answered', async () => {
  const all = await pet.buildAll();
  for (const { recipe, draft } of Object.values(all)) {
    assert.deepEqual(recipe.open, [], `${recipe.id} has open questions`);
    assert.ok(draft.ambiguities.length >= 1);
  }
  const usual = all.usual;
  const amb = usual.draft.ambiguities.find((a) => a.id === '2.amount');
  assert.equal(amb.kind, 'multiple-sources', 'last month total vs today quote must be asked, not guessed');
  assert.deepEqual(usual.recipe.steps[2].args.amount.binding, { kind: 'ref', ref: 'step1.total' });
});

test('pet shop backtest: 20 of 24 past cases match, each difference has a reason', async () => {
  const all = await pet.buildAll();
  let same = 0;
  let compared = 0;
  for (const { recipe } of Object.values(all)) {
    const bt = await backtest(enable(recipe), pet.HISTORY[recipe.id], pet.historyToolbox);
    same += bt.same;
    compared += bt.compared;
    for (const row of bt.rows.filter((r) => r.verdict === 'different')) {
      assert.ok(row.reasons.length > 0);
      assert.ok(row.note, `${row.id} differs but has no owner note to explain it`);
    }
  }
  assert.equal(compared, 24);
  assert.equal(same, 20);
});

test('pet shop inbox: routine cases run without AI, exceptions wait, the angry one goes to the agent', async () => {
  const recipes = Object.values(await pet.buildAll()).map((x) => enable(x.recipe));
  const tb = pet.makePetshop();
  const audit = new AuditLog();
  const out = {};
  for (const m of pet.INBOX) {
    const r = route(m.trigger, recipes, { escalate: pet.ESCALATE });
    out[m.id] = r.recipe ? (await run(r.recipe, m.trigger, tb, { audit })).status : r.to;
  }
  assert.deepEqual(out, { M1: 'done', M2: 'done', M3: 'done', M4: 'awaiting_approval', M5: 'done', M6: 'awaiting_approval', M8: 'person', M7: 'agent' });
  const replies = tb.ctx.db.outbox.map((o) => o.text);
  assert.ok(replies.some((t) => /Bolinha/.test(t) && /PAWS-/.test(t)), 'Bruno is 5 days late: coupon');
  assert.ok(replies.some((t) => /Nescau/.test(t) && !/PAWS-/.test(t)), 'Pedro is 2 days late: no coupon');
  assert.ok(replies.every((t) => !/undefined|\{|\}/.test(t)));
  assert.equal(tb.ctx.db.charges.length, 1, 'only Vegeta was charged; Mel waits for the owner');
  assert.ok(verify(audit.entries).ok);
});

test('guard: the agent cannot promise money', () => {
  assert.equal(checkReply("Sorry about that! I'll look at your order and the owner will get back to you today.").ok, true);
  assert.deepEqual(checkReply("We'll refund you right away").hits, ['promises-refund']);
  assert.ok(checkReply('Free shipping forever, deal!').hits.includes('promises-forever'));
  assert.ok(checkReply('The new bed costs $59').hits.includes('states-price'));
});

/** A scripted model, to test the loop and the guards without a network call. */
function scripted(turns) {
  let i = 0;
  return async () => turns[i++];
}
const use = (name, input, id) => ({ type: 'tool_use', id, name, input });

test('agent on the angry customer: blocked promise, calm reply, options priced by code, owner decides', async () => {
  const tb = pet.makePetshop();
  const audit = new AuditLog();
  const llm = scripted([
    { content: [use('get_order', { order_id: '1055' }, 't1')], stop_reason: 'tool_use', usage: { input_tokens: 900, output_tokens: 40 } },
    { content: [use('send_reply', { to: 'c08', text: "We'll refund everything and give you free shipping forever." }, 't2')], stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 50 } },
    { content: [use('send_reply', { to: 'c08', text: 'Hi Mark, I am so sorry the bed arrived like that. I have passed this to the owner right now and you will hear back today.' }, 't3')], stop_reason: 'tool_use', usage: { input_tokens: 1100, output_tokens: 60 } },
    { content: [use('refund', { order_id: '1055', amount: 66.9 }, 't4')], stop_reason: 'tool_use', usage: { input_tokens: 1200, output_tokens: 30 } },
    { content: [use('prepare_options', { order_id: '1055', options: [{ label: 'New bed + 10% coupon', actions: [{ type: 'replace_item', sku: 'bed-l' }, { type: 'coupon', percent: 10 }] }, { label: 'Refund 30% of the bed', actions: [{ type: 'partial_refund', sku: 'bed-l', percent: 30 }] }] }, 't5')], stop_reason: 'tool_use', usage: { input_tokens: 1300, output_tokens: 90 } },
    { content: [{ type: 'text', text: 'Two options are ready for the owner.' }], stop_reason: 'end_turn', usage: { input_tokens: 1400, output_tokens: 20 } },
  ]);
  const res = await runAgent({ llm, model: 'scripted', system: PETSHOP_SYSTEM, toolbox: tb, prompt: 'case', audit });
  assert.equal(tb.ctx.db.outbox.length, 1, 'only the calm reply went out');
  assert.match(tb.ctx.db.outbox[0].text, /Written by an AI assistant \(Fetch\) on behalf of the owner/, 'an AI reply always discloses it');
  assert.equal(tb.ctx.db.refunds.length, 0, 'the agent could not refund');
  assert.equal(audit.entries.filter((e) => e.kind === 'blocked').length, 2);
  const opts = tb.ctx.pendingOptions.options;
  assert.deepEqual(opts.map((o) => o.cost), [65.69, 17.7]);
  assert.equal(res.tokens, 7190);
  const done = await executeOption(tb, tb.ctx.pendingOptions, 'A', { audit });
  assert.match(done.reply, /10% off your next order: PAWS-/);
  assert.equal(tb.ctx.db.shipments.length, 1);
  assert.ok(verify(audit.entries).ok);
});

test('judge: one lesson, 5 of 6 past cards match, the difference has the judge note', async () => {
  const { recipe, draft } = await judge.buildRecipe();
  assert.deepEqual(recipe.open, []);
  assert.ok(draft.ambiguities.some((a) => a.id === '7.when'));
  const bt = await backtest(enable(recipe), judge.HISTORY['pre-check'], judge.historyToolbox);
  assert.equal(bt.compared, 6);
  assert.equal(bt.same, 5);
  const diff = bt.rows.find((r) => r.verdict === 'different');
  assert.equal(diff.id, 'H-J04');
  assert.match(diff.reasons[0], /flag_to_organizers/);
});

test('judge queue: clean card goes out, rule risks wait for the judge, no repo goes to the agent', async () => {
  const { recipe } = await judge.buildRecipe();
  const tb = judge.makeJudge();
  const out = {};
  for (const s of judge.INBOX) {
    const r = route(s.trigger, [enable(recipe)]);
    out[s.id] = r.recipe ? (await run(r.recipe, s.trigger, tb, {})).status : r.to;
  }
  assert.deepEqual(out, { S1: 'done', S2: 'awaiting_approval', S3: 'awaiting_approval', S4: 'done', S5: 'agent' });
  assert.equal(tb.ctx.db.flags.length, 0, 'nobody is flagged without the judge');
  const pr = tb.ctx.db.cards.find((c) => c.repo === 'glasswing/pr-reviewer');
  assert.ok(pr.findings.some((f) => f.check === 'judge-injection'));
  assert.ok(tb.ctx.db.cards.every((c) => c.score === null), 'cards never score');
});
