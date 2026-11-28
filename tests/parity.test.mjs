// The judge checks are a port of Judge's Clerk (Python). expected.json is what
// the ORIGINAL Python code finds on the same fixtures (scripts/parity_dump.py;
// CI regenerates it from a fresh checkout of judges-clerk before this runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REPOS, EVENT } from '../src/scenarios/judge/fixtures.js';
import { checkMeta, checkTimeline, checkTree, checkSecrets, checkReadme } from '../src/scenarios/judge/checks.js';

const expected = JSON.parse(readFileSync(new URL('./parity/expected.json', import.meta.url), 'utf8'));
const tag = (fs) => fs.map((f) => `${f.check}|${f.severity}`).sort();

for (const [name, r] of Object.entries(REPOS)) {
  test(`parity with the Python Clerk: ${name}`, () => {
    const mine = {
      license: tag(checkMeta(r.meta)),
      timeline: tag(checkTimeline(r.meta, r.commits, EVENT.kickoff, EVENT.freeze)),
      files: tag(checkTree(r.paths)),
      secrets: tag(checkSecrets(r.files)),
      readme: tag(checkReadme(r.files['README.md'])),
    };
    assert.deepEqual(mine, expected[name]);
  });
}
