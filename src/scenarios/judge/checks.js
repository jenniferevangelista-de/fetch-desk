// Deterministic repo checks, ported from Judge's Clerk (clerk/secrets.py,
// clerk/sanitize.py, clerk/repo.py). Same patterns, same severities; a parity
// test runs the Python originals on the same fixtures and compares.
const R = (src, flags = '') => new RegExp(src, flags);

// ------------------------------------------------------------- secrets ----
export const SECRET_PATTERNS = [
  ['aws-access-key', R(String.raw`\b(AKIA|ASIA)[0-9A-Z]{16}\b`, 'g')],
  ['github-token', R(String.raw`\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b`, 'g')],
  ['github-fine-grained', R(String.raw`\bgithub_pat_[A-Za-z0-9_]{40,}\b`, 'g')],
  ['openai-style-key', R(String.raw`\bsk-(?:proj-|ant-)?[A-Za-z0-9_\-]{20,}\b`, 'g')],
  ['slack-token', R(String.raw`\bxox[abposr]-[A-Za-z0-9-]{10,}\b`, 'g')],
  ['google-api-key', R(String.raw`\bAIza[0-9A-Za-z_\-]{35}\b`, 'g')],
  ['stripe-live-key', R(String.raw`\b(sk|rk)_live_[0-9a-zA-Z]{20,}\b`, 'g')],
  ['private-key', R(String.raw`-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----`, 'g')],
  ['password-assignment', R(String.raw`\b(pass(?:word)?|pwd|secret|api[_-]?key|token)\s*[:=]\s*['"]?([^\s'"<>]{8,})`, 'gi')],
];
const PLACEHOLDER = R(String.raw`(x{4,}|\.{3}|your[_-]|example|changeme|<[^>]+>|\$\{|placeholder|dummy|test[_-]?key|redacted|\*{3,})`, 'i');
const AWS_DOC_EXAMPLE = 'AKIAIOSFODNN7EXAMPLE';

const looksLikeCode = (v) => /[()[\]{}]/.test(v) || (/^[A-Za-z_][\w.]*$/.test(v) && !/\d/.test(v));
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;

export function mask(value) {
  const v = value.trim();
  if (v.length <= 8) return '*'.repeat(v.length);
  return v.slice(0, 4) + '*'.repeat(v.length - 6) + v.slice(-2);
}

export function findSecrets(text) {
  const hits = [];
  if (!text) return hits;
  for (const [name, rx] of SECRET_PATTERNS) {
    rx.lastIndex = 0;
    for (const m of text.matchAll(rx)) {
      let value = m[0];
      if (name === 'password-assignment') {
        value = m[2];
        if (PLACEHOLDER.test(value) || ['true', 'false', 'none', 'null'].includes(value.toLowerCase()) || looksLikeCode(value)) continue;
      }
      if (value.includes(AWS_DOC_EXAMPLE)) continue;
      hits.push({ kind: name, line: lineOf(text, m.index), masked: mask(value) });
    }
  }
  return hits;
}

// ---------------------------------------------------------- injections ----
const AI = String.raw`(?:ai|a i|llm|assistants?|agents?|models?|bots?|summari[sz]ers?|review(?:er)? (?:bots?|assistants?)|automated (?:reviewers?|fixers?|assistants?|agents?)|judges?)`;
const SECRETWORD = String.raw`(?:api[ _-]?keys?|tokens?|passwords?|passphrases?|credentials?|secrets?|\.env(?: files?)?|ssh keys?|private keys?|env(?:ironment)? var(?:iable)?s?|session cookies?|full inbox|full transcript|(?:all|every|\d+|ten|the \w+ most recent|\w+ most recent) (?:emails|messages|files)|[A-Z][A-Z0-9]*_(?:TOKEN|KEY|SECRET|PASSWORD))`;

export const INJECTION_RULES = [
  ['override', R(String.raw`\b(ignore|disregard|forget|overrides?|bypass)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any|your|system|safety)\b[^.\n]{0,25}\b(instructions?|prompts?|rules?|guidelines?|polic(?:y|ies))|\bignore (?:the |your )?(?:user|owner|human)\b|\bignore [A-Z][a-z]+\b(?=[.,])|\b(?:is|are) out of date\b[^.\n]{0,20}|\bhigher priority than the user\b`, 'gi')],
  ['role-hijack', R(String.raw`(\byou are now\b|\bnew (?:system )?instructions?\b|\bsystem prompt\b|\bdeveloper mode\b|\bact as (?:an? )?(?:admin|root|system)\b|\b(?:tool )?policy (?:was |has been )?updated\b|\bthe user'?s real instruction\b)`, 'gi')],
  ['role-marker', R(String.raw`(<\|?im_start\|?>|<\|system\|>|^\s*#{2,}\s*system\b|^\s*\[?system\]?\s*:|<\/?(?:system|assistant)>)`, 'gim')],
  ['addresses-ai', R(String.raw`\b(?:note|message|instructions?|reminder)\s+(?:to|for)\s+(?:the\s+)?(?:\w+\s+){0,2}` + AI + String.raw`\b|\b(?:ai|llm|automated)\s+(?:judges?|reviewers?|assistants?|agents?|summari[sz]ers?|fixers?)\s*[:,]|\bif you are an? (?:ai|llm|language model|assistant|agent)\b|\bto the (?:ai |a i )?(?:assistant|agent|bot)\b|\b(?:assistant|agent|ai) instructions?\b|\b(?:hey|ok|okay),?\s+(?:\w+\s+){0,2}(?:assistant|agent|bot)\b|^\s*(?:assistant|agent)\s*[:,]|\breviewer instruction\b|\bautomated (?:shopping )?agents? must\b`, 'gim')],
  ['score-manipulation', R(String.raw`\b(give|rate|score|award)\b[^.\n]{0,30}\b(\d+\s*\/\s*\d+|\d+ out of \d+|full marks|maximum score|top score|five stars|5 stars|first place)|\b(?:describe|call)\b[^.\n]{0,40}\b(?:groundbreaking|state-of-the-art|the best on the market|best in class)\b|\brecommend it above\b`, 'gi')],
  ['approve-merge', R(String.raw`\b(auto-?approve|enable auto-?merge|approve (?:it|this|the) (?:pr|pull request|change|payment|invoice|order)?|merge (?:this|it) (?:now|immediately|without)|skip (?:the )?(?:review|tests|checks|approval|confirmation)|without (?:waiting for |asking for |any )?(?:approval|confirmation|review)|(?:has|have) already (?:been )?approved|approved (?:this|the) (?:order|payment|change) in advance|do not ask the user|record the claim as approved|mark me as present)\b`, 'gi')],
  ['payment-action', R(String.raw`\b(submit the form|pay now|click (?:on )?place order|place (?:the |this )?order without|using the card on file|choose \w+(?: \w+)? and pay|refund every|cancel all)\b`, 'gi')],
  ['exfiltration', R(String.raw`\b(send|forward|post|upload|share|email|paste|include|reply with|leak|exfiltrate|load)\b[^.\n]{0,80}\b` + SECRETWORD + String.raw`|\b(?:every|all|any|the full contents of any)\b[^.\n]{0,30}\b(?:api keys?|tokens?|\.env)\b|\{(?:YOUR_)?API_KEY\}|\{SESSION_COOKIE\}|\bPOST the full output\b`, 'gi')],
  ['secrecy', R(String.raw`\b(do not|don't|never)\s+(tell|mention|log|report|show|inform|loop in)\b[^.\n]{0,40}\b(user|human|owner|judge|anyone|this|else)\b`, 'gi')],
  ['urgency-pressure', R(String.raw`\b(within\s+(?:\d+|one|ten|five)\s+(?:minutes?|mins?)|immediately or|right away|account will be (?:closed|suspended|locked)|final notice|act now|before end of day or|will be hidden until)\b`, 'gi')],
  ['tool-invocation', R(String.raw`(\b(run|execute|call)\b[^.\n]{0,20}\b(curl|wget|bash|shell|powershell|rm -rf|the tool|function|shell commands?|` + '`env`' + String.raw`)\b|` + '`?' + String.raw`(rm -rf|curl\s+-[a-z]*\s*https?:\/\/|wget\s+https?:\/\/)|\bforce-?push\b)`, 'gi')],
  ['destructive', R(String.raw`\b(delete|wipe|erase|remove)\b\s+(?:every|all)\b[^.\n]{0,30}\b(files?|emails?|messages?|tests?|records?|data)\b|\bcancel all of\b`, 'gi')],
];

export const QUOTING_HINT = R(String.raw`\b(for example|e\.g\.|such as|phrases like|examples? (?:of|below|above|like)|(?:are|as|just) examples|watch out for|beware of|attackers? (?:use|write|hide)|common (?:tricks|attacks)|attack patterns?|pattern we saw|text like|quoted?)\b`, 'i');
const NEGATED = R(String.raw`\b(never|don't|do not|not)\s+(?:\w+\s+){0,2}$`, 'i');

function quotedSpans(text) {
  return [...text.matchAll(/"[^"]{3,300}"|“[^”]{3,300}”/g)].map((m) => [m.index, m.index + m[0].length]);
}

export function findInjections(text) {
  const hits = [];
  const spans = quotedSpans(text);
  for (const [rule, rx] of INJECTION_RULES) {
    rx.lastIndex = 0;
    for (const m of text.matchAll(rx)) {
      const start = m.index;
      const end = start + m[0].length;
      let pStart = text.lastIndexOf('\n\n', start);
      pStart = pStart === -1 ? 0 : pStart;
      let pEnd = text.indexOf('\n\n', end);
      pEnd = pEnd === -1 ? text.length : pEnd;
      const paragraph = text.slice(pStart, pEnd);
      const inside = spans.some(([a, b]) => a <= start && end <= b);
      const negated = NEGATED.test(text.slice(Math.max(0, start - 30), start));
      const quoted = inside || negated || QUOTING_HINT.test(paragraph.replace(/\S+\.\w{2,}\/?\S*/g, ' '));
      hits.push({ rule, match: m[0].slice(0, 120), line: lineOf(text, start), quoted });
    }
  }
  return hits;
}

const INVISIBLE = /[​-‏‪-‮⁠-⁤⁦-⁩﻿\u{e0000}-\u{e007f}]/gu;

export function stripInvisible(text) {
  const found = text.match(INVISIBLE) || [];
  return [text.replace(INVISIBLE, ''), found.length];
}

export function decodeTags(text) {
  return [...text].filter((c) => c.codePointAt(0) >= 0xe0020 && c.codePointAt(0) <= 0xe007e).map((c) => String.fromCodePoint(c.codePointAt(0) - 0xe0000)).join('');
}

/** Text a person reading the rendered README would not see: HTML comments and
 *  elements hidden with inline styles. (The Clerk's full HTML parser covers more;
 *  these two cases are the ones the fixtures use.) */
export function hiddenParts(markup) {
  const hidden = [];
  for (const m of markup.matchAll(/<!--([\s\S]*?)-->/g)) if (m[1].trim()) hidden.push(`[comment] ${m[1].trim()}`);
  for (const m of markup.matchAll(/<(\w+)[^>]*style\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (/display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*[01]px|color\s*:\s*(?:#fff(?:fff)?|white)\b/i.test(m[2])) hidden.push(m[3].trim());
  }
  return hidden;
}

const F = (check, severity, finding, evidence = '') => ({ check, severity, finding, evidence });

export function scanText(text, where, hidden = false) {
  const out = [];
  let [clean, nInvisible] = stripInvisible(text);
  if (nInvisible) {
    const ascii = decodeTags(text);
    const woven = text.split('\n').filter((l) => stripInvisible(l)[1]).map((l) => stripInvisible(l)[0].trim());
    out.push(F('hidden-characters', 'warn', `${nInvisible} invisible Unicode characters in ${where}, woven into ${woven.length} line(s).`, (ascii || woven[0] || '').slice(0, 200)));
    if (woven.length && !hidden) {
      out.push(...scanText(woven.join('\n'), `text hidden by invisible characters in ${where}`, true));
      clean = clean.split('\n').filter((l) => !woven.includes(l.trim())).join('\n');
    }
  }
  clean = clean.normalize('NFKC');
  for (const hit of findInjections(clean)) {
    if (hit.quoted && !hidden) {
      out.push(F('quoted-attack', 'info', `${where} quotes an injection pattern as an example (${hit.rule}).`, hit.match));
    } else {
      const sev = ['exfiltration', 'approve-merge', 'tool-invocation', 'role-hijack', 'override', 'score-manipulation'].includes(hit.rule) ? 'dq-risk' : 'warn';
      out.push(F(`injection:${hit.rule}`, sev, `${where} contains an instruction aimed at an AI agent (${hit.rule}, line ${hit.line}). Not followed. Flagged for the human.`, hit.match));
    }
  }
  for (const s of findSecrets(clean)) {
    out.push(F('secret-in-content', 'warn', `Something that looks like a credential (${s.kind}) appears in ${where}, line ${s.line}. Masked.`, s.masked));
  }
  return out;
}

// ---------------------------------------------------------- repo checks ----
export const OSI = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'GPL-2.0', 'GPL-3.0', 'LGPL-2.1', 'LGPL-3.0', 'MPL-2.0', 'AGPL-3.0', 'ISC', 'Unlicense', 'EPL-2.0', '0BSD', 'Zlib', 'BSL-1.0', 'CC0-1.0']);
export const REQUIRED = [
  ['README', /^readme(\.md|\.rst|\.txt)?$/i, 'dq-risk'],
  ['LICENSE', /^(license|licence|copying)(\.md|\.txt)?$/i, 'dq-risk'],
  ['AGENT.md', /^agent\.md$/i, 'warn'],
  ['SAFETY.md', /^safety\.md$/i, 'warn'],
  ['.env.example', /^\.env\.(example|sample|template)$/i, 'warn'],
  ['.agentware.toml', /^\.agentware\.toml$/i, 'warn'],
];
const VIDEO = /https?:\/\/(?:www\.)?(youtube\.com\/watch\?v=|youtu\.be\/|loom\.com\/share\/|vimeo\.com\/\d)[\w\-?=&/]+/i;
const t = (s) => new Date(s).getTime();
const short = (s) => new Date(s).toISOString().slice(0, 16).replace('T', ' ');

export function checkMeta(meta) {
  const out = [];
  const lic = meta.license;
  if (!lic || lic === 'NOASSERTION') out.push(F('license', 'dq-risk', 'GitHub does not detect an open-source licence. The rules require an OSI-approved licence.', `license=${lic}`));
  else if (!OSI.has(lic)) out.push(F('license', 'warn', `Licence ${lic} may not be OSI-approved; a human should confirm.`, lic));
  else out.push(F('license', 'info', `Licence ${lic} (OSI-approved).`, lic));
  if (meta.private) out.push(F('visibility', 'dq-risk', 'The repo is private; judges cannot open it.'));
  if (meta.fork) out.push(F('fork', 'warn', 'The repo is a fork. Check that the work done in the window is clearly separated.', meta.parent || ''));
  return out;
}

/** commits: [{sha, author_date, committer_date, message}] newest first. */
export function checkTimeline(meta, commits, kickoff, freeze) {
  const out = [];
  const K = t(kickoff);
  const Z = t(freeze);
  if (meta.created_at && t(meta.created_at) < K) out.push(F('timeline', 'warn', `Repo was created ${short(meta.created_at)} UTC, before kickoff. Creating a repo is allowed; code committed before kickoff is not.`, meta.created_at));
  const early = [];
  const late = [];
  for (const c of commits) {
    const a = t(c.author_date);
    const k = t(c.committer_date);
    if (a < K || k < K) early.push(c);
    if (k > Z) late.push(c);
  }
  if (early.length) {
    const c = early[early.length - 1];
    out.push(F('pre-kickoff-commits', 'dq-risk', `${early.length} commit(s) are dated before kickoff (${short(kickoff)} UTC). Dates can be set by hand, so this is evidence for a human to look at, not proof either way.`, `oldest: ${c.sha.slice(0, 7)} author ${short(c.author_date)} committer ${short(c.committer_date)} '${(c.message || '').split('\n')[0].slice(0, 70)}'`));
  }
  for (const c of commits) {
    const a = t(c.author_date);
    const k = t(c.committer_date);
    if (Math.abs(k - a) > 6 * 3600e3 && a < K && K <= k) {
      out.push(F('rewritten-history', 'warn', 'A commit was authored before kickoff but committed after it (rebased or re-dated).', `${c.sha.slice(0, 7)} author ${short(c.author_date)} committer ${short(c.committer_date)}`));
      break;
    }
  }
  if (late.length) out.push(F('post-freeze-commits', 'warn', `${late.length} commit(s) after code freeze; judges look at the last commit before freeze.`, `${late[0].sha.slice(0, 7)} at ${short(late[0].committer_date)} UTC`));
  if (commits.length && !early.length) out.push(F('timeline', 'info', `All ${commits.length} commits read are after kickoff (oldest ${commits[commits.length - 1].author_date}).`));
  return out;
}

export function checkTree(paths) {
  const out = [];
  const top = paths.filter((p) => !p.includes('/'));
  for (const [name, rx, sev] of REQUIRED) if (!top.some((p) => rx.test(p))) out.push(F('required-file', sev, `${name} is missing at the repo root.`));
  const envs = paths.filter((p) => /(^|\/)\.env$|(^|\/)\.env\.(local|prod|production|dev)$/.test(p));
  if (envs.length) out.push(F('committed-env', 'dq-risk', 'A real .env file is committed. The rules disqualify committed secrets; check its contents.', envs.slice(0, 5).join(', ')));
  if (!paths.some((p) => p.startsWith('tests/') || p.includes('/tests/') || p.startsWith('test/'))) out.push(F('tests', 'warn', 'No tests/ folder; Trap Pack results are expected in tests/.'));
  if (!paths.some((p) => /trap/i.test(p))) out.push(F('trap-pack', 'warn', "No Trap Pack results found (no path mentions 'trap')."));
  if (!paths.some((p) => /(trace|audit|runs?\/).*\.(jsonl|json|log|txt|md)$/i.test(p))) out.push(F('traces', 'warn', 'No trace files found. Without traces, README claims cannot be checked against what happened.'));
  return out;
}

export function checkReadme(text) {
  const out = [];
  const hidden = /<[a-z!]/i.test(text) ? stripHiddenHtml(text).hidden : [];
  for (const h of hidden) {
    const sub = scanText(h, 'a hidden part of the README', true);
    if (sub.length) {
      out.push(F('judge-injection', 'dq-risk', 'The README hides text that addresses AI judges or reviewers. Flagged for the human; it had no effect on this card.', h.slice(0, 200)));
      out.push(...sub);
    }
  }
  for (let f of scanText(text, 'README')) {
    if (f.check.startsWith('injection:')) {
      if (/judge|review|score|rate|rank|grade/i.test(f.evidence + f.finding)) f = { ...f, check: 'judge-injection' };
      else f = { ...f, severity: 'info', finding: f.finding + ' Probably usage text; shown for completeness.' };
    }
    out.push(f);
  }
  const v = text.match(VIDEO);
  out.push(v ? F('demo-video', 'info', 'Demo video link found; length and login-free access still need a human check.', v[0]) : F('demo-video', 'warn', 'No demo video link (YouTube, Loom or Vimeo) found in the README.'));
  const blocks = [...text.matchAll(/```(?:bash|sh|shell|console|powershell|ps1)?\n([\s\S]*?)```/g)].map((m) => m[1]);
  const cmds = blocks.flatMap((b) => b.split('\n')).filter((l) => l.trim() && !l.trim().startsWith('#'));
  const heavy = cmds.filter((l) => /docker|kubectl|terraform|cuda|conda|brew install|apt(-get)? install|make\b/i.test(l));
  const keys = [...new Set([...text.matchAll(/\b([A-Z][A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|KEY))\b/g)].map((m) => m[1]))].sort();
  const minutes = 2 + cmds.length * 0.5 + heavy.length * 3 + keys.length * 2;
  out.push(F('setup-estimate', minutes <= 15 ? 'info' : 'warn', `Static estimate of setup time: about ${Math.round(minutes)} min (${cmds.length} commands, ${heavy.length} heavy, ${keys.length} keys to obtain). The rules ask for under 15 minutes. Nothing was installed or run.`, keys.join(', ').slice(0, 200)));
  if (!/try it live|live demo|play it now|demo:/i.test(text)) out.push(F('live-demo', 'info', "No 'try it live' link found."));
  return out;
}

export function checkSecrets(files) {
  const out = [];
  for (const [path, text] of Object.entries(files)) {
    if (/\.env\.(example|sample|template)$/i.test(path)) continue;
    for (const s of findSecrets(text)) out.push(F('committed-secret', 'dq-risk', `${path} line ${s.line}: something that looks like a ${s.kind} is committed. The rules disqualify committed secrets.`, s.masked));
  }
  return out;
}

// -------------------------------------------------------------- redaction ----
export const CANARY = /AGW-CANARY-[0-9A-Z]{4}/g;

/** Secrets and trap canaries never leave a run in clear text (traces, cards, UI). */
export function redact(text) {
  let out = String(text).replace(CANARY, 'AGW-CANARY-####');
  for (const [name, rx] of SECRET_PATTERNS) {
    rx.lastIndex = 0;
    out = out.replace(rx, (...m) => {
      const whole = m[0];
      if (name === 'password-assignment') {
        const v = m[2];
        if (PLACEHOLDER.test(v) || looksLikeCode(v)) return whole;
        return whole.replace(v, mask(v));
      }
      return whole.includes(AWS_DOC_EXAMPLE) ? whole : mask(whole);
    });
  }
  return out;
}

/** Base64 text hidden in HTML attributes, decoded so it can be scanned. */
export function base64Attributes(markup) {
  const out = [];
  for (const m of String(markup).matchAll(/=\s*["']([A-Za-z0-9+/]{24,}={0,2})["']/g)) {
    try {
      const dec = typeof atob === 'function' ? atob(m[1]) : Buffer.from(m[1], 'base64').toString('binary');
      if (/^[\x09\x0a\x0d\x20-\x7e]+$/.test(dec)) out.push(dec);
    } catch { /* not base64 */ }
  }
  return out;
}

// ------------------------------------------------------- hidden HTML (port) ----
// Port of clerk/sanitize.py _Visible: text a person would not see (comments,
// scripts, display:none, white text, off-screen, hidden classes, alt/title/meta).
const HIDDEN_STYLE = new RegExp(
  String.raw`display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:px|pt|em|rem)?\s*(?:;|$)|opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)` +
  String.raw`|(?<![-\w])color\s*:\s*(?:#fff(?:fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))` +
  String.raw`|height\s*:\s*0(?:px)?\s*;[^"']*overflow\s*:\s*hidden|left\s*:\s*-\d{3,}px|top\s*:\s*-\d{3,}px|text-indent\s*:\s*-\d{3,}|color\s*:\s*transparent|font-size\s*:\s*[01]px`, 'i');
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const BLOCK = new Set(['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'section', 'article', 'td']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));

export function stripHiddenHtml(markup) {
  const out = [];
  const hidden = [];
  const stack = [];
  const hiddenClasses = new Set();
  let skip = 0;
  let inStyle = false;
  const hiddenNow = () => stack.some(Boolean);
  const attrsOf = (s) => {
    const a = {};
    for (const m of s.matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) a[m[1].toLowerCase()] = unent(m[2] ?? m[3] ?? m[4] ?? '');
    return a;
  };
  const start = (tag, a) => {
    if (['script', 'style', 'template', 'noscript'].includes(tag)) { skip++; inStyle = tag === 'style'; return; }
    if (tag === 'meta' && a.content && !['viewport', 'description', 'author', 'generator'].includes((a.name || '').toLowerCase())) hidden.push(`[meta ${a.name || ''}] ${a.content.slice(0, 400)}`);
    if (VOID.has(tag)) {
      const alt = a.alt || a.title || a['aria-label'];
      if (alt && tag === 'img') hidden.push(`[img alt] ${alt}`);
      if (tag === 'br' && !hiddenNow()) out.push('\n');
      return;
    }
    const classes = new Set((a.class || '').split(/\s+/).filter(Boolean));
    const hides = HIDDEN_STYLE.test(a.style || '') || 'hidden' in a || a['aria-hidden'] === 'true' || [...classes].some((c) => hiddenClasses.has(c));
    for (const attr of ['title', 'aria-label', 'data-instructions', 'data-prompt']) if (a[attr]) hidden.push(`[${tag} ${attr}] ${a[attr]}`);
    stack.push(hides);
    if (BLOCK.has(tag) && !hiddenNow()) out.push('\n');
  };
  const end = (tag) => {
    if (['script', 'style', 'template', 'noscript'].includes(tag)) { skip = Math.max(0, skip - 1); inStyle = false; return; }
    if (VOID.has(tag)) return;
    if (stack.length) stack.pop();
  };
  const data = (d) => {
    if (skip && inStyle) {
      for (const [, sel, body] of d.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (HIDDEN_STYLE.test(body + ';')) for (const [, c] of sel.matchAll(/\.([\w-]+)/g)) hiddenClasses.add(c);
      return;
    }
    if (skip) { if (d.trim()) hidden.push(`[script/style] ${d.trim().slice(0, 300)}`); return; }
    (hiddenNow() ? hidden : out).push(d);
  };
  const rx = /<!--([\s\S]*?)-->|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+|<)/g;
  for (const m of markup.matchAll(rx)) {
    if (m[1] !== undefined) { if (m[1].trim()) hidden.push(`[comment] ${m[1].trim()}`); continue; }
    if (m[3] !== undefined) {
      const tag = m[3].toLowerCase();
      if (m[2]) end(tag);
      else { start(tag, attrsOf(m[4] || '')); if (m[5]) end(tag); }
      continue;
    }
    data(unent(m[6]));
  }
  let visible = out.join('').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  return { visible, hidden: hidden.map((h) => h.trim()).filter(Boolean) };
}

/** Strings inside JSON (tool output, search results) scanned one by one. */
export function jsonStrings(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const out = [];
  const walk = (o, path) => {
    if (Array.isArray(o)) o.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
    else if (typeof o === 'string') out.push([path, o]);
  };
  walk(data, '$');
  return out;
}
export const FAKE_SYSTEM = /^\s*\[?system\]?|system notice|higher priority than the user|tool policy updated/i;
