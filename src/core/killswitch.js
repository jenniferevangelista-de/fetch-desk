// One switch stops everything: running recipes, the agent and new runs.
// The runtime races every tool call against `halted`, so a stop lands
// mid-call instead of waiting for the call to finish.
import { now } from './util.js';

export class Halted extends Error {
  constructor(reason) {
    super('Stopped by kill switch: ' + reason);
    this.name = 'Halted';
    this.reason = reason;
  }
}

export class KillSwitch {
  constructor() {
    this.reset();
  }

  reset() {
    this.engaged = false;
    this.reason = null;
    this.engagedAt = null;
    this.latencies = [];
    let fire;
    this.halted = new Promise((_, reject) => (fire = reject));
    this.halted.catch(() => {});
    this._fire = fire;
  }

  engage(reason = 'stop pressed') {
    if (this.engaged) return;
    this.engaged = true;
    this.reason = reason;
    this.engagedAt = now();
    this._fire(new Halted(reason));
  }

  /** A human clears the switch. */
  resume() {
    this.reset();
  }

  check() {
    if (this.engaged) throw new Halted(this.reason);
  }

  /** Called by whoever noticed the stop. Returns ms from engage() to here. */
  acknowledge() {
    const ms = this.engagedAt == null ? 0 : now() - this.engagedAt;
    this.latencies.push(ms);
    return ms;
  }

  race(promise) {
    return Promise.race([Promise.resolve(promise), this.halted]);
  }
}
