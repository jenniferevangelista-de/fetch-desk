// Fetchy's voice: lines recorded ahead of time (scripts/make_voices.py) and
// looked up by their exact text. A line with no recording stays silent and is
// still written on screen. Browsers block sound until the first tap or key, so
// the first line waits for it.

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
let table = null;
let current = null;
let queue = [];
let waiting = false;
let onTap = () => {};

const read = () => { try { return localStorage.getItem('fetch-voice') !== 'off'; } catch { return true; } };

export const voice = {
  on: read(),
  speaking: false,
  async load() {
    if (table) return;
    try { table = await (await fetch('web/voice/voices.json?v=9')).json(); } catch { table = {}; }
  },
  has(text) { return !!table?.[norm(text)]; },
  /** Say these lines in order; anything still playing or queued is dropped. */
  say(lines, { onLine } = {}) {
    this.stop();
    queue = lines.map((text, i) => ({ text, i, onLine }));
    next();
  },
  stop() {
    queue = [];
    if (current) { const a = current; current = null; a.pause(); }
    setSpeaking(false);
  },
  setOn(v) {
    this.on = v;
    try { localStorage.setItem('fetch-voice', v ? 'on' : 'off'); } catch { /* private mode */ }
    if (!v) this.stop();
  },
  onNeedTap(fn) { onTap = fn; },
  /** Resolves once everything queued has been spoken, or after `max` ms. */
  async idle(max = 30000) {
    await new Promise((r) => setTimeout(r, 60));
    const t0 = performance.now();
    while ((current || queue.length || waiting) && performance.now() - t0 < max) await new Promise((r) => setTimeout(r, 100));
  },
};

function setSpeaking(on) {
  voice.speaking = on;
  if (on) document.body.dataset.speaking = '1'; else delete document.body.dataset.speaking;
}

function next() {
  if (current || waiting) return;
  const item = queue.shift();
  if (!item) return setSpeaking(false);
  item.onLine?.(item.i);
  const id = table?.[norm(item.text)];
  if (!voice.on || !id) return next();
  const a = new Audio(`web/voice/${id}.mp3`);
  current = a;
  setSpeaking(true);
  const done = () => { if (current !== a) return; current = null; next(); };
  a.addEventListener('ended', done);
  a.addEventListener('error', done);
  a.play().catch((e) => {
    if (current !== a) return;
    current = null;
    if (e?.name !== 'NotAllowedError') return next();
    queue.unshift(item);
    setSpeaking(false);
    waiting = true;
    onTap(true);
    const go = () => {
      removeEventListener('pointerdown', go, true);
      removeEventListener('keydown', go, true);
      waiting = false;
      onTap(false);
      next();
    };
    addEventListener('pointerdown', go, true);
    addEventListener('keydown', go, true);
  });
}
