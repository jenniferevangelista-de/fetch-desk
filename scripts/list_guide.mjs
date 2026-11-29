// Prints every line Fetchy says in the app, by language, for make_voices.py.
import { GUIDE } from '../web/guide.js';

const out = {};
for (const [lang, all] of Object.entries(GUIDE)) {
  out[lang] = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('g.')));
}
process.stdout.write(JSON.stringify(out, null, 1) + '\n');
