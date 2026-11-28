// Teach mode: a person solves one case with the same buttons they always use.
// Every button is a typed tool call; we keep the call and what it returned.
import { clone, now } from './util.js';

export class Recorder {
  constructor(toolbox, trigger, { taughtBy = 'owner' } = {}) {
    this.toolbox = toolbox;
    this.trigger = clone(trigger);
    this.steps = [];
    this.taughtBy = taughtBy;
    this.startedAt = now();
  }

  async act(tool, args) {
    const spec = this.toolbox.tools[tool];
    if (!spec) throw new Error(`Unknown tool: ${tool}`);
    const output = await spec.run(clone(args), this.toolbox.ctx);
    this.steps.push({ tool, args: clone(args), output: clone(output) });
    return output;
  }

  finish() {
    return {
      scenario: this.toolbox.scenario,
      trigger: this.trigger,
      steps: this.steps,
      taughtBy: this.taughtBy,
      teachMs: Math.round(now() - this.startedAt),
    };
  }
}
