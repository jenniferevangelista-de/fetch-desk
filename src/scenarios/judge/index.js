// Judge scenario: teach -> compile -> answer the questions -> recipe.
import { Recorder } from '../../core/recorder.js';
import { compile, resolve } from '../../core/compiler.js';
import { makeJudge } from './tools.js';
import { LESSON, HISTORY, INBOX, ESCALATE, teach } from './script.js';

export { LESSON, HISTORY, INBOX, ESCALATE, makeJudge };

export async function recordLesson() {
  return teach(new Recorder(makeJudge(), LESSON.trigger, { taughtBy: 'judge' }));
}

export async function buildRecipe() {
  const recording = await recordLesson();
  const draft = compile(recording, makeJudge());
  const recipe = resolve(draft, LESSON.answers);
  return { recording, draft, recipe };
}

export const historyToolbox = () => makeJudge();
