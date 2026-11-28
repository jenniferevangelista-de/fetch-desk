// Append-only, hash-chained audit trail. Each entry carries the hash of the
// previous one, so editing, deleting or reordering an entry breaks the chain
// and verify() says where. Same record layout as Judge's Clerk.
import { sha256Hex } from './sha256.js';
import { canonical, clone } from './util.js';

export const GENESIS = '0'.repeat(64);

const digest = (rec) => sha256Hex(canonical(rec));

export class AuditLog {
  constructor({ clock, redact } = {}) {
    this.entries = [];
    this.redact = redact || null; // applied before hashing: what is chained is what is stored
    this.listeners = [];
    this.clock = clock || (() => new Date().toISOString());
  }

  subscribe(fn) {
    this.listeners.push(fn);
    return () => (this.listeners = this.listeners.filter((f) => f !== fn));
  }

  write(kind, data = {}) {
    const prev = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
    const body = this.redact ? JSON.parse(this.redact(JSON.stringify(data))) : clone(data);
    const rec = { seq: this.entries.length, ts: this.clock(), kind, data: body, prev };
    rec.hash = digest(rec);
    this.entries.push(rec);
    for (const fn of this.listeners) {
      try { fn(rec); } catch { /* a broken listener never stops the audit */ }
    }
    return rec;
  }

  toJSONL() {
    return this.entries.map((e) => JSON.stringify(e)).join('\n') + (this.entries.length ? '\n' : '');
  }
}

/** { ok: true } or { ok: false, at: seq of the first bad entry, why } */
export function verify(entries) {
  let prev = GENESIS;
  for (let i = 0; i < entries.length; i++) {
    const { hash, ...body } = entries[i];
    if (body.seq !== i) return { ok: false, at: i, why: 'sequence gap' };
    if (body.prev !== prev) return { ok: false, at: i, why: 'previous hash does not match' };
    if (digest(body) !== hash) return { ok: false, at: i, why: 'entry was edited' };
    prev = hash;
  }
  return { ok: true, entries: entries.length, head: prev };
}

export function parseJSONL(text) {
  return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

/** One readable line per entry: the replay view. */
export function replay(entries) {
  return entries.map((r) => {
    const d = r.data || {};
    const n = String(r.seq).padStart(3, '0');
    switch (r.kind) {
      case 'tool_call': return `[${n}] CALL     ${d.tool} ${JSON.stringify(d.args)}`.slice(0, 220);
      case 'tool_result': return `[${n}] RESULT   ${d.tool} -> ${d.summary || ''}`.slice(0, 220);
      case 'skip': return `[${n}] SKIP     ${d.tool} (${d.why})`;
      case 'approval_requested': return `[${n}] WAIT     ${d.tool}: ${d.why}`;
      case 'approval': return `[${n}] ${String(d.decision).toUpperCase().padEnd(8)} ${d.tool} by ${d.by}`;
      case 'tool_cancelled': return `[${n}] CANCEL   ${d.tool} (in flight when stopped; result discarded)`;
      case 'blocked': return `[${n}] BLOCK    ${d.what} (${d.rule})`;
      case 'halt': return `[${n}] HALT     ${d.why} after ${d.latency_ms} ms`;
      case 'route': return `[${n}] ROUTE    ${d.to} (${d.why})`;
      default: return `[${n}] ${r.kind.toUpperCase().padEnd(8)} ${JSON.stringify(d)}`.slice(0, 220);
    }
  });
}
