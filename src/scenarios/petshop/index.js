// Pet shop scenario: teach -> compile -> answer the questions -> recipe.
import { Recorder } from '../../core/recorder.js';
import { compile, resolve } from '../../core/compiler.js';
import { makePetshop } from './tools.js';
import { LESSONS, HISTORY, INBOX, ESCALATE, teach } from './script.js';

export { LESSONS, HISTORY, INBOX, ESCALATE, makePetshop };

export async function recordLesson(key) {
  const tb = makePetshop();
  const rec = new Recorder(tb, LESSONS[key].trigger);
  return teach(rec, key);
}

export async function buildRecipe(key) {
  const recording = await recordLesson(key);
  const draft = compile(recording, makePetshop());
  const recipe = resolve(draft, LESSONS[key].answers);
  return { recording, draft, recipe };
}

export async function buildAll() {
  const out = {};
  for (const key of Object.keys(LESSONS)) out[key] = await buildRecipe(key);
  return out;
}

export const historyToolbox = (c) => makePetshop({ today: c.today || '2026-11-20' });
