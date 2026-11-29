// Fetch's unattended shift, run in a Solari cloud sandbox (getsolari.com, an Agentware partner):
// nothing runs on your machine, and the trace comes back here to be verified.
//   npm install --no-save @solarisdk/sandbox
//   SOLARI_API_KEY=slr_... node scripts/solari_shift.mjs      (the free plan is enough)
// What it does, in one isolated microVM that is always killed at the end:
//   1. clones the public repo (no key or secret is sent to the sandbox; the agent replays recorded runs)
//   2. runs the unattended shift: node cli.mjs run
//   3. kill switch drill in the cloud: a slow shift starts, `node cli.mjs stop` from a second
//      process stops it mid-run, and a new shift refuses to start until `node cli.mjs resume`
//   4. brings the shift's hash-chained trace back and verifies the chain here
// Ctrl+C here kills the sandbox too: stopping reaches the cloud.
// Writes traces/solari-shift-<time>.jsonl and bench/solari_results.json.
import { writeFileSync } from 'node:fs';
import { verify, parseJSONL } from '../src/core/audit.js';

const REPO = process.env.FETCH_REPO || 'https://github.com/jenniferevangelista-de/fetch-desk';
if (!process.env.SOLARI_API_KEY) { console.error('Needs SOLARI_API_KEY (Solari console, API Keys; the free plan is enough).'); process.exit(2); }
let SandboxClient;
try { ({ SandboxClient } = await import('@solarisdk/sandbox')); } catch { console.error('Needs the Solari SDK: npm install --no-save @solarisdk/sandbox'); process.exit(2); }

const ms = (t0) => Math.round(performance.now() - t0);
const report = { at: new Date().toISOString(), partner: 'Solari', repo: REPO, steps: [] };
const t0 = performance.now();
const sbx = await new SandboxClient({ apiKey: process.env.SOLARI_API_KEY }).create();
report.steps.push({ step: 'sandbox created', ms: ms(t0) });
console.log(`Solari sandbox up in ${ms(t0)} ms`);

let killed = false;
const kill = async (why) => { if (killed) return; killed = true; try { await sbx.kill(); } catch {} console.log(`sandbox killed (${why})`); };
process.on('SIGINT', async () => { await kill('Ctrl+C here: the stop reaches the cloud'); process.exit(130); });

const sh = async (label, cmd, timeoutMs = 300_000) => {
  const s = performance.now();
  const r = await sbx.commands.run('sh', { args: ['-lc', cmd], timeoutMs });
  const out = String(r.stdout || '') + String(r.stderr || '');
  report.steps.push({ step: label, ms: ms(s), exit: r.exitCode ?? r.exit_code ?? null, tail: out.trim().split('\n').slice(-6) });
  return out;
};

try {
  console.log(await sh('environment', 'uname -sm; node --version; nproc'));
  await sh('clone the public repo', `git clone -q --depth 1 ${REPO} /tmp/fetch && cd /tmp/fetch && git log -1 --format='%h %s' | cut -c1-80`);
  const shift = await sh('unattended shift', 'cd /tmp/fetch && node cli.mjs run');
  console.log(shift.trim().split('\n').slice(-3).join('\n'));
  const drill = await sh('kill switch drill in the cloud',
    'cd /tmp/fetch && (node cli.mjs run --pace 0.4 > /tmp/slow.log 2>&1 &) && sleep 2 && node cli.mjs stop "drill: stop from a second process in the Solari sandbox" && sleep 2 && tail -2 /tmp/slow.log && echo "--- a new shift while stopped:" && (node cli.mjs run 2>&1 | tail -1; true) && node cli.mjs resume');
  console.log(drill.trim());
  const name = (shift.match(/Trace (traces\/shift-[\w-]+\.jsonl)/) || [])[1];
  if (!name) throw new Error('the shift did not report its trace file');
  const trace = await sh('bring the trace back', `cd /tmp/fetch && cat ${name}`, 60_000);
  const step = report.steps.pop(); // keep the trace out of the step tails
  report.steps.push({ step: step.step, ms: step.ms, exit: step.exit, bytes: trace.length });
  const entries = parseJSONL(trace);
  const v = verify(entries);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const file = `traces/solari-shift-${stamp}.jsonl`;
  writeFileSync(new URL(`../${file}`, import.meta.url), trace.endsWith('\n') ? trace : trace + '\n');
  report.trace = { file, entries: entries.length, chain: v.ok ? 'intact' : 'BROKEN', head: v.head };
  console.log(`trace back here: ${file} (${entries.length} entries, chain ${v.ok ? 'intact' : 'BROKEN'})`);
} finally {
  await kill('done');
  report.steps.push({ step: 'sandbox killed', ms: ms(t0) });
  report.total_ms = ms(t0);
  writeFileSync(new URL('../bench/solari_results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(`bench/solari_results.json written (${(report.total_ms / 1000).toFixed(1)} s in all).`);
}
