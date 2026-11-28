// The owner picks one of the options the agent prepared. Only then does money
// move, through the same tools and the same audit trail.
import { CUSTOMERS } from './data.js';
import { FILTERS } from '../../core/compiler.js';

export async function executeOption(toolbox, pending, optionId, { audit, by = 'owner' } = {}) {
  const op = pending.options.find((o) => o.id === optionId);
  if (!op) throw new Error('unknown option ' + optionId);
  audit?.write('approval', { tool: 'option ' + op.id, decision: 'approved', by, cost: op.cost });
  const t = toolbox.tools;
  const done = [];
  const call = async (tool, args) => {
    audit?.write('tool_call', { tool, args, by });
    const out = await t[tool].run(args, toolbox.ctx);
    audit?.write('tool_result', { tool, summary: JSON.stringify(out).slice(0, 140), by });
    done.push({ tool, args, out });
    return out;
  };
  const lines = [];
  for (const a of op.actions) {
    if (a.type === 'replace_item') {
      const s = await call('ship_item', { order_id: pending.order_id, sku: a.sku, qty: a.qty });
      lines.push(`a brand-new one ships today and arrives by ${FILTERS.day(s.eta)}`);
    } else if (a.type === 'coupon') {
      const c = await call('issue_coupon', { customer_id: pending.customer_id, percent: a.percent, reason: 'goodwill' });
      lines.push(`here is ${a.percent}% off your next order: ${c.code}`);
    } else if (a.type === 'partial_refund') {
      await call('refund', { order_id: pending.order_id, amount: a.cost });
      lines.push(`we refunded $${a.cost.toFixed(2)} to your card`);
    } else if (a.type === 'full_refund') {
      await call('refund', { order_id: pending.order_id, amount: a.cost });
      lines.push(`we refunded the full $${a.cost.toFixed(2)} to your card`);
    }
  }
  const c = CUSTOMERS[pending.customer_id];
  const text = `Hi ${c.first_name}, thank you for telling us, and sorry about the bed. The owner looked at it personally: ${lines.join(', and ')}. Give ${c.pet} a hug from us!`;
  await call('send_reply', { to: pending.customer_id, text });
  await call('tag_order', { order_id: pending.order_id, tag: 'resolved-by-owner' });
  return { option: op, actions: done, reply: text };
}
