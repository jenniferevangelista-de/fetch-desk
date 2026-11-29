// Guardrails in code for the agent. The agent may read, write a calm holding
// reply and prepare options for a person. It may not promise money, discounts
// or anything "forever", and it never gets the tools that move money.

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

/** Wrap a toolbox so a call from the agent is checked before it runs. */
export function guardedCall(toolbox, audit) {
  return async (tool, args) => {
    const spec = toolbox.tools[tool];
    if (!spec || spec.agent !== true) {
      audit?.write('blocked', { what: tool, rule: 'not an agent tool (money and irreversible actions stay with the owner)' });
      return { blocked: true, why: 'This tool is not available to the agent. Prepare options for the owner instead.' };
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
