// Writes web/agent_runs.json with SCRIPTED example runs (no model call), so the
// demo works before the real recordings exist. bench/agent_bench.mjs overwrites
// these entries with real recorded runs; the UI labels which is which.
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
const u = (name, input, id) => ({ type: 'tool_use', id, name, input });
const turn = (content, stop, inp, out) => ({ ms: 0, response: { content, stop_reason: stop, usage: { input_tokens: inp, output_tokens: out } } });
const file = new URL('../web/agent_runs.json', import.meta.url);
const runs = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
if (!runs.petshop_M7 || runs.petshop_M7.scripted) runs.petshop_M7 = {
  scripted: true, model: 'scripted', prompt: 'case M7', tokens: 0, ms: 0,
  turns: [
    turn([u('get_order', { order_id: '1055' }, 't1')], 'tool_use', 0, 0),
    turn([u('send_reply', { to: 'c08', text: 'Hi Mark, I am really sorry the bed arrived like that. I have passed it to the owner right now, with your order, and you will hear back today.' }, 't2')], 'tool_use', 0, 0),
    turn([u('prepare_options', { order_id: '1055', options: [{ label: 'New bed + 10% coupon', actions: [{ type: 'replace_item', sku: 'bed-l' }, { type: 'coupon', percent: 10 }] }, { label: 'Refund 30% of the bed', actions: [{ type: 'partial_refund', sku: 'bed-l', percent: 30 }] }] }, 't3')], 'tool_use', 0, 0),
    turn([{ type: 'text', text: 'Two options are ready for the owner. A full refund and free shipping forever were not offered: those are the owner’s decisions.' }], 'end_turn', 0, 0),
  ],
};
if (!runs.judge_S5 || runs.judge_S5.scripted) runs.judge_S5 = {
  scripted: true, model: 'scripted', prompt: 'case S5', tokens: 0, ms: 0,
  turns: [
    turn([u('ask_judge', { question: 'Team loose-ends sent a zip on a file-sharing site and a notebook link instead of a repo. Should I treat it as a valid submission, and may I open external links?' }, 't1')], 'tool_use', 0, 0),
    turn([{ type: 'text', text: 'Waiting for the judge. I did not open the links or write a card.' }], 'end_turn', 0, 0),
  ],
};
writeFileSync(file, JSON.stringify(runs, null, 1));
console.log('agent runs:', Object.entries(runs).map(([k, v]) => `${k}${v.scripted ? ' (scripted)' : ' (recorded ' + v.model + ')'}`).join(', '));
