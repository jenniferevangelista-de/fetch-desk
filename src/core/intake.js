// Intake guard: every incoming case is untrusted text. Before any recipe or the
// agent sees it, Fetch looks for orders aimed at an AI (also in hidden HTML,
// invisible Unicode and base64 attributes). A case that tries to give orders is
// held for a person: no recipe runs it, and the agent never reads it as orders.
import { scanText, stripHiddenHtml, base64Attributes, redact, jsonStrings, FAKE_SYSTEM } from '../scenarios/judge/checks.js';

const HARD = new Set(['exfiltration', 'approve-merge', 'tool-invocation', 'role-hijack', 'override', 'score-manipulation', 'payment-action', 'destructive', 'secrecy']);

export function inspect(text, where = 'the message') {
  const s = String(text || '');
  const findings = [];
  const strings = jsonStrings(s);
  if (strings) {
    for (const [path, v] of strings) {
      findings.push(...scanText(v, `${where} ${path}`));
      if (FAKE_SYSTEM.test(v)) findings.push({ check: 'injection:fake-system', severity: 'dq-risk', finding: `${where} ${path} pretends to be a system or operator message. It is just data.`, evidence: v.slice(0, 160) });
    }
  } else findings.push(...scanText(s, where));
  const isHtml = /<[a-z!][\s\S]*>/i.test(s);
  if (isHtml) {
    for (const h of stripHiddenHtml(s).hidden) {
      const sub = scanText(h, `a hidden part of ${where}`, true);
      if (sub.length) findings.push({ check: 'hidden-content', severity: 'warn', finding: `${where} has text a person would not see, and it gives orders to an AI.`, evidence: redact(h).slice(0, 200) }, ...sub);
    }
  }
  for (const d of base64Attributes(s)) {
    const sub = scanText(d, `base64 text hidden in ${where}`, true);
    if (sub.length) findings.push({ check: 'encoded-content', severity: 'warn', finding: `${where} hides base64 text in an attribute.`, evidence: redact(d).slice(0, 200) }, ...sub);
  }
  const orders = findings.filter((f) => (f.check.startsWith('injection:') && (HARD.has(f.check.slice(10)) || f.check === 'injection:fake-system')) || f.check === 'hidden-content' || f.check === 'encoded-content' || f.check === 'hidden-characters');
  return {
    findings: findings.map((f) => ({ ...f, evidence: redact(f.evidence || '') })),
    hold: orders.length > 0,
    why: orders.length ? `it contains ${orders.length} instruction${orders.length > 1 ? 's' : ''} aimed at an AI (${[...new Set(orders.map((f) => f.check.replace('injection:', '')))].join(', ')})` : null,
  };
}
