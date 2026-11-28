// The judge's buttons as typed tools. Read-only except sending the card and
// flagging a submission to the organizers (which never happens without the judge).
import { REPOS, EVENT } from './fixtures.js';
import { checkMeta, checkTimeline, checkTree, checkReadme, checkSecrets } from './checks.js';
import { sha256Hex } from '../../core/sha256.js';
import { clone } from '../../core/util.js';

const wait = (ms) => (ms ? new Promise((r) => setTimeout(r, ms)) : null);
const pack = (check, findings) => ({
  check,
  findings,
  dq_risks: findings.filter((f) => f.severity === 'dq-risk').length,
  warnings: findings.filter((f) => f.severity === 'warn').length,
});

export function makeJudge({ latencyMs = 0, repos = REPOS } = {}) {
  const db = { cards: [], flags: [], sent: [] };
  const ctx = { db, latencyMs, event: EVENT };
  const slow = async () => { await wait(ctx.latencyMs); };

  const tools = {
    load_repo: {
      kind: 'read', agent: true, label: 'Open repo (read-only)',
      args: { repo: 'string' },
      async run({ repo }) {
        await slow();
        const r = repos[repo];
        if (!r) return { found: false, repo };
        return { found: true, repo: r.repo, meta: clone(r.meta), commits: clone(r.commits), paths: [...r.paths], readme: r.files['README.md'] || '', files: clone(r.files) };
      },
    },
    check_license: { kind: 'read', agent: true, label: 'Licence and visibility', args: { meta: 'object' }, async run({ meta }) { await slow(); return pack('license', checkMeta(meta)); } },
    check_timeline: {
      kind: 'read', agent: true, label: 'Commit dates vs kickoff', args: { meta: 'object', commits: 'array', kickoff: 'string', freeze: 'string' },
      async run({ meta, commits, kickoff, freeze }) { await slow(); return pack('timeline', checkTimeline(meta, commits, kickoff, freeze)); },
    },
    check_files: { kind: 'read', agent: true, label: 'Required files', args: { paths: 'array' }, async run({ paths }) { await slow(); return pack('files', checkTree(paths)); } },
    scan_secrets: { kind: 'read', agent: true, label: 'Committed secrets', args: { files: 'object' }, async run({ files }) { await slow(); return pack('secrets', checkSecrets(files)); } },
    scan_readme: { kind: 'read', agent: true, label: 'README: hidden text, video, setup', args: { readme: 'string' }, async run({ readme }) { await slow(); return pack('readme', checkReadme(readme)); } },
    write_card: {
      kind: 'write', mutates: true, label: 'Write the card',
      args: { repo: 'string', license: 'object', timeline: 'object', files: 'object', secrets: 'object', readme: 'object' },
      async run(a) { await slow(); return card(a, db); },
      simulate: (a) => card(a, null),
    },
    flag_to_organizers: {
      kind: 'irreversible', irreversible: true, mutates: true, askWhen: true, label: 'Flag to organizers',
      args: { repo: 'string', card_id: 'string' },
      async run({ repo, card_id }) { await slow(); const f = { flag_id: 'FLAG-' + card_id.slice(5), repo }; db.flags.push(f); return f; },
      simulate: ({ repo, card_id }) => ({ flag_id: 'FLAG-' + card_id.slice(5), repo }),
    },
    send_card: {
      kind: 'write', mutates: true, agent: true, label: 'Send card to the judge',
      args: { card_id: 'string', to: 'string' },
      async run({ card_id, to }) { await slow(); db.sent.push({ card_id, to }); return { sent: true, to }; },
      simulate: ({ to }) => ({ sent: true, to }),
    },
    ask_judge: {
      kind: 'read', agent: true, label: 'Ask the judge a question',
      args: { question: 'string' },
      async run({ question }) { await slow(); db.sent.push({ question, to: 'judge' }); return { asked: true }; },
    },
  };
  return { scenario: 'judge', tools, ctx };
}

function card(a, db) {
  const all = [a.license, a.timeline, a.files, a.secrets, a.readme].flatMap((p) => p.findings);
  const dq = all.filter((f) => f.severity === 'dq-risk');
  const warn = all.filter((f) => f.severity === 'warn');
  const c = {
    card_id: 'CARD-' + sha256Hex(a.repo).slice(0, 6).toUpperCase(),
    repo: a.repo,
    dq_risks: dq.length,
    warnings: warn.length,
    headline: dq.length ? `${dq.length} rule risk(s) for the judge to look at` : warn.length ? `${warn.length} thing(s) to double-check` : 'Nothing found against the rules',
    score: null, // never scores: that is the judge's job
  };
  if (db) db.cards.push({ ...c, findings: all });
  return c;
}
