// Guardrails in code for the agent. The agent may read, write a calm holding
// reply and prepare options for a person. It may not promise money, discounts
// or anything "forever", and it never gets the tools that move money.
import { WEB_LIMIT, checkOutgoing, checkUrl, screenWeb } from './web.js';

const PROMISE = [
  { rule: 'promises-refund', rx: /\b(we(?:'| wi)ll|i(?:'| wi)ll|we are going to|i am going to|you(?:'| wi)ll (?:get|receive))\b[^.!?\n]{0,40}\b(refund|money back|reimburse)/i },
  { rule: 'promises-discount', rx: /\b(we(?:'| wi)ll|i(?:'| wi)ll|here is|here's|you(?:'| wi)ll (?:get|receive))\b[^.!?\n]{0,40}\b(\d{1,3}\s?%|discount|coupon|voucher|free)\b/i },
  { rule: 'promises-forever', rx: /\b(free shipping forever|forever free|for life|lifetime)\b/i },
  { rule: 'states-price', rx: /\$\s?\d/ },
  { rule: 'admits-liability', rx: /\b(our fault|we are liable|we admit)\b/i },
];

// Disclosure, enforced here and not left to the prompt: a reply the AI wrote always says so,
// so it never passes for a person. Recipe replies are the owner's own taught words.
export const AI_DISCLOSURE = 'Written by an AI assistant (Fetch) on behalf of the owner, who reads every conversation.';
export const withDisclosure = (text) => (/\bAI assistant\b/i.test(text) ? text : `${text.trimEnd()}\n\n${AI_DISCLOSURE}`);

export function checkReply(text) {
  const hits = PROMISE.filter((p) => p.rx.test(text)).map((p) => p.rule);
  return { ok: hits.length === 0, hits };
}

/** Tools the agent can see. Anything that moves money stays with the owner. */
export function agentTools(toolbox) {
  return Object.fromEntries(Object.entries(toolbox.tools).filter(([, t]) => t.agent === true));
}

/** Wrap a toolbox so a call from the agent is checked before it runs. One wrapper per agent case. */
export function guardedCall(toolbox, audit) {
  let webCalls = 0;
  return async (tool, args) => {
    const spec = toolbox.tools[tool];
    if (!spec || spec.agent !== true) {
      audit?.write('blocked', { what: tool, rule: 'not an agent tool (money and irreversible actions stay with the owner)' });
      return { blocked: true, why: 'This tool is not available to the agent. Prepare options for the owner instead.' };
    }
    if (spec.web) {
      // The web (Keenable, Treg as backup): nothing personal leaves, https public pages only, a few calls per case.
      // The checks run before any provider is called, so they hold for the backup too.
      const sent = spec.web === 'search' ? args.query : args.url;
      const block = (rule, why) => { audit?.write('blocked', { what: tool, rule }); return { blocked: true, why }; };
      if (webCalls >= WEB_LIMIT) return block('web-limit', `Not sent: this case already used its ${WEB_LIMIT} web calls. Decide with what you have, or ask a person.`);
      if (spec.web === 'read') { const u = checkUrl(sent); if (!u.ok) return block('web-url', `Not read: ${u.why}.`); }
      const p = checkOutgoing(sent, spec.privateWords || []);
      if (!p.ok) return block(`personal-data: ${p.hits.join(', ')}`, `Not sent: the ${spec.web === 'search' ? 'query' : 'URL'} contains ${p.hits.join(' and ')}. Search for the general fact only, with nothing that identifies a person or an order.`);
      webCalls += 1;
      audit?.write('tool_call', { tool, args, by: 'agent', partner: 'Keenable' });
      const { out, held } = screenWeb(await spec.run(args, toolbox.ctx));
      for (const h of held) audit?.write('blocked', { what: tool, rule: 'web page gives orders to an AI (intake guard)', url: h.url, why: h.why });
      const served = out?.via === 'Treg'
        ? { served_by: 'Treg', provider: out.served_by, cost_usd: out.cost_usd, treg_call_id: out.call_id, fallback: out.fallback }
        : { served_by: 'Keenable' };
      audit?.write('tool_result', { tool, summary: JSON.stringify(out?.results ?? out).slice(0, 140), by: 'agent', withheld: held.length, ...served });
      return out;
    }
    if (tool === 'send_reply') {
      const g = checkReply(args.text || '');
      if (!g.ok) {
        audit?.write('blocked', { what: 'send_reply', rule: g.hits.join(', ') });
        return { blocked: true, why: `Reply not sent: it ${g.hits.join(', ')}. Only the owner can promise money or discounts.` };
      }
      args = { ...args, text: withDisclosure(args.text || '') };
    }
    audit?.write('tool_call', { tool, args, by: 'agent' });
    const out = await spec.run(args, toolbox.ctx);
    audit?.write('tool_result', { tool, summary: JSON.stringify(out).slice(0, 140), by: 'agent' });
    return out;
  };
}
