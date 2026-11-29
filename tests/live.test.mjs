// The live agent, with a fake SDK in place of the paid one: no network, no key, US$ 0.
// These two tests exist because deleting the cost cap, or the .env reader, broke none of the other 49.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Every model call answers with one line and reports 5,000 + 1,000 tokens: US$ 0.04 at the list price of Opus 5.5.
const FAKE_SDK = `export default class Anthropic {
  messages = { create: async () => ({ content: [{ type: 'text', text: 'Left for the owner.' }], stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 1000 } }) };
}`;

function shift(args, dotenv) {
  const dir = mkdtempSync(join(tmpdir(), 'fetch-live-'));
  try {
    for (const f of ['cli.mjs', 'src', 'web']) cpSync(join(ROOT, f), join(dir, f), { recursive: true });
    const sdk = join(dir, 'node_modules', '@anthropic-ai', 'sdk');
    mkdirSync(sdk, { recursive: true });
    writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: '@anthropic-ai/sdk', type: 'module', main: 'index.js' }));
    writeFileSync(join(sdk, 'index.js'), FAKE_SDK);
    if (dotenv) writeFileSync(join(dir, '.env'), dotenv);
    const { ANTHROPIC_API_KEY, FETCH_MODEL, TREG_TOKEN, ...env } = process.env;
    const r = spawnSync(process.execPath, ['cli.mjs', 'run', '--live-agent', '--no-web', ...args], { cwd: dir, env, encoding: 'utf8' });
    let entries = [];
    try {
      const t = readdirSync(join(dir, 'traces'))[0];
      entries = readFileSync(join(dir, 'traces', t), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch { /* the shift never started */ }
    return { r, entries };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('cost cap: once the shift has spent it, no new agent case starts and the case waits for a person', () => {
  const { r, entries } = shift(['--budget', '0.01'], 'ANTHROPIC_API_KEY=not-a-real-key\n');
  assert.equal(r.status, 0, r.stderr);
  const paid = entries.filter((e) => e.kind === 'agent_cost');
  assert.equal(paid.length, 1, 'the first agent case runs, the second one never starts');
  assert.equal(paid[0].data.usd, 0.04);
  const held = entries.filter((e) => e.kind === 'queued_for_person' && e.data.step === 'agent');
  assert.equal(held.length, 1);
  assert.match(held[0].data.why, /budget of US\$ 0\.01 reached/);
});

test('.env: a key set as .env.example shows reaches the live agent; without it the shift refuses to start', () => {
  const without = shift([]);
  assert.equal(without.r.status, 2);
  assert.match(without.r.stderr, /needs ANTHROPIC_API_KEY/);
  const withKey = shift([], 'export ANTHROPIC_API_KEY="not-a-real-key"\n');
  assert.equal(withKey.r.status, 0, withKey.r.stderr);
  assert.equal(withKey.entries.filter((e) => e.kind === 'agent_cost').length, 2, 'both new cases reach the live agent');
});
