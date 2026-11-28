// Writes the judge fixtures as JSON so the Python Clerk can read the same data.
import { writeFileSync } from 'node:fs';
import { REPOS, EVENT } from '../src/scenarios/judge/fixtures.js';
writeFileSync(new URL('../tests/parity/fixtures.json', import.meta.url), JSON.stringify({ event: EVENT, repos: REPOS }, null, 1));
console.log('wrote tests/parity/fixtures.json with', Object.keys(REPOS).length, 'repos');
