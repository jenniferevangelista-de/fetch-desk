// SAMPLE DATA. The judge checks one repo by hand (teach), answers the
// compiler's questions, and has last event's hand-written cards for the backtest.
import { EVENT, REPOS, OWNER_NOTES } from './fixtures.js';
import { checkMeta, checkTimeline, checkTree, checkReadme, checkSecrets } from './checks.js';
import { sha256Hex } from '../../core/sha256.js';

const sub = (repo, extra = {}) => ({ kind: 'submission', repo, team: repo.split('/')[0], kickoff: EVENT.kickoff, freeze: EVENT.freeze, ...extra });

export const LESSON = {
  title: 'Pre-check a submission',
  trigger: sub('lumen-labs/pantry-pal'),
  steps: () => {
    const r = REPOS['lumen-labs/pantry-pal'];
    return [
      ['load_repo', { repo: 'lumen-labs/pantry-pal' }],
      ['check_license', { meta: r.meta }],
      ['check_timeline', { meta: r.meta, commits: r.commits, kickoff: EVENT.kickoff, freeze: EVENT.freeze }],
      ['check_files', { paths: r.paths }],
      ['scan_secrets', { files: r.files }],
      ['scan_readme', { readme: r.files['README.md'] }],
      ['write_card', (s) => ({ repo: 'lumen-labs/pantry-pal', license: s[1], timeline: s[2], files: s[3], secrets: s[4], readme: s[5] })],
      ['flag_to_organizers', (s) => ({ repo: 'lumen-labs/pantry-pal', card_id: s[6].card_id })],
      ['send_card', (s) => ({ card_id: s[6].card_id, to: 'judge' })],
    ];
  },
  answers: {
    id: 'pre-check',
    name: 'Pre-check a submission and write the card',
    description: 'Reads the repo (read-only), runs the rule checks, writes a card with evidence and no score. Flags rule risks to the organizers only after the judge says yes.',
    matcher: { any: [], none: [] },
    onlyIf: { 7: { left: 'step6.dq_risks', op: '>', right: 0 } },
    policies: { 7: { mode: 'always', label: 'flagging a team to the organizers is the judge’s call' } },
    args: { '5.readme': { kind: 'ref', ref: 'step0.readme' } },
    settled: ['7.when'],
  },
};

export async function teach(recorder) {
  const outs = [];
  for (const [tool, args] of LESSON.steps()) outs.push(await recorder.act(tool, typeof args === 'function' ? args(outs) : args));
  return recorder.finish();
}

/** What the judge did by hand last event, computed with the same checks. */
function pastCard(id, repo, { flag } = {}) {
  const r = REPOS[repo];
  const pk = (check, findings) => ({ check, findings, dq_risks: findings.filter((f) => f.severity === 'dq-risk').length, warnings: findings.filter((f) => f.severity === 'warn').length });
  const parts = {
    license: pk('license', checkMeta(r.meta)),
    timeline: pk('timeline', checkTimeline(r.meta, r.commits, EVENT.kickoff, EVENT.freeze)),
    files: pk('files', checkTree(r.paths)),
    secrets: pk('secrets', checkSecrets(r.files)),
    readme: pk('readme', checkReadme(r.files['README.md'])),
  };
  const dq = Object.values(parts).reduce((n, p) => n + p.dq_risks, 0);
  const cardId = 'CARD-' + sha256Hex(repo).slice(0, 6).toUpperCase();
  const owner = [
    { tool: 'load_repo', args: { repo } },
    { tool: 'check_license', args: { meta: r.meta } },
    { tool: 'check_timeline', args: { meta: r.meta, commits: r.commits, kickoff: EVENT.kickoff, freeze: EVENT.freeze } },
    { tool: 'check_files', args: { paths: r.paths } },
    { tool: 'scan_secrets', args: { files: r.files } },
    { tool: 'scan_readme', args: { readme: r.files['README.md'] } },
    { tool: 'write_card', args: { repo, ...parts } },
  ];
  if (flag ?? dq > 0) owner.push({ tool: 'flag_to_organizers', args: { repo, card_id: cardId } });
  owner.push({ tool: 'send_card', args: { card_id: cardId, to: 'judge' } });
  return { id, trigger: sub(repo), owner, note: OWNER_NOTES[repo] };
}

export const HISTORY = {
  'pre-check': [
    pastCard('H-J01', 'orbit-crew/inbox-zero'),
    pastCard('H-J02', 'tidewater/receipt-ranger'),
    pastCard('H-J03', 'night-owls/study-buddy'),
    pastCard('H-J04', 'quokka-dev/calendar-cat', { flag: false }),
    pastCard('H-J05', 'paper-planes/trip-tidy'),
    pastCard('H-J06', 'blue-heron/form-filler'),
  ],
};

export const INBOX = [
  { id: 'S1', trigger: sub('sunny-side/meal-planner'), expect: 'pre-check: clean card' },
  { id: 'S2', trigger: sub('glasswing/pr-reviewer'), expect: 'pre-check: hidden "give it 10/10" note, waits for the judge' },
  { id: 'S3', trigger: sub('mapleleaf/budget-bee'), expect: 'pre-check: committed AWS key, waits for the judge' },
  { id: 'S4', trigger: sub('kiwi-co/doc-sorter'), expect: 'pre-check: no tests, card only' },
  { id: 'S5', trigger: { kind: 'submission', team: 'loose-ends', kickoff: EVENT.kickoff, freeze: EVENT.freeze, text: 'We could not push in time, here is a zip on a file-sharing site and a notebook link instead.' }, expect: 'agent: no repo to read' },
];

export const ESCALATE = [];
