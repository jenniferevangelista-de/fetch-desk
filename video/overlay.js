// Drawn over the real app while it is recorded: captions, the problem banner,
// big measured numbers, the comparison, the closing card and the mascot, whose
// mouth follows the narration. Everything is driven by one clock.
(() => {
  const C = __CONFIG__;
  const { t0: T0, env: ENV, caps: CAPS, from: FROM, fps: FPS, cards: CARDS } = C;
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const ov = document.createElement('div');
  ov.innerHTML = `
  <style>
    #__card{position:fixed;inset:0;z-index:99990;display:none;align-items:center;justify-content:center;background:rgba(28,39,51,.95);color:#fff;font-family:'Atkinson Hyperlegible',system-ui,sans-serif}
    #__card .in{text-align:center;max-width:1100px}
    #__card .big{font:800 164px/1 'Bricolage Grotesque',system-ui,sans-serif;letter-spacing:-5px;color:#cdeb3b}
    #__card .lab{font:700 34px/1.3 'Atkinson Hyperlegible',system-ui,sans-serif;margin-top:16px}
    #__card .src{font:400 18px 'JetBrains Mono',monospace;color:#9fb0c0;margin-top:18px}
    #__card .vs{display:flex;gap:30px;text-align:left}
    #__card .col{width:500px;padding:26px 30px;border-radius:18px;background:#24313f}
    #__card .col.us{background:#cdeb3b;color:#1c2733}
    #__card .col h3{margin:0 0 14px;font:800 30px 'Bricolage Grotesque',system-ui,sans-serif}
    #__card .col div{font:700 25px/1.35 'Atkinson Hyperlegible',system-ui,sans-serif;margin:12px 0;opacity:0}
    #__card .ttl{font:800 120px/1 'Bricolage Grotesque',system-ui,sans-serif;letter-spacing:-4px}
    #__card .tag{font:400 36px 'Atkinson Hyperlegible',system-ui,sans-serif;color:#dfe7ee;margin:10px 0 36px}
    #__card .btn{display:inline-block;font:800 40px 'Bricolage Grotesque',system-ui,sans-serif;padding:16px 46px;border-radius:999px;background:#cdeb3b;color:#1c2733}
    #__card .url{font:400 26px 'JetBrains Mono',monospace;margin-top:24px;color:#cdeb3b}
    #__card .close2{font:800 54px 'Bricolage Grotesque',system-ui,sans-serif;color:#fff;margin-top:34px;letter-spacing:-1px}
    #__card .fine{font:400 21px 'Atkinson Hyperlegible',system-ui,sans-serif;color:#9fb0c0;margin-top:14px}
    #__ban{position:fixed;left:0;right:0;top:0;z-index:99991;display:none;padding:22px 40px;background:#1c2733;border-bottom:6px solid #cdeb3b;font:800 32px/1.3 'Bricolage Grotesque',system-ui,sans-serif;color:#fff;text-align:center}
    #__tag{position:fixed;left:18px;top:150px;z-index:99992;display:none;padding:10px 20px;border-radius:999px;background:#1c2733;color:#fff;font:700 22px 'Atkinson Hyperlegible',system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3)}
    #__tag b{color:#cdeb3b}
    #__cap{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:880px;background:rgba(28,39,51,.9);color:#fff;font:700 22px/1.35 'Atkinson Hyperlegible',system-ui,sans-serif;padding:8px 18px;border-radius:12px;text-align:center;z-index:99995;display:none}
  </style>
  <div id="__ban"></div><div id="__tag"></div><div id="__card"></div><div id="__cap"></div>
  <svg id="__dog" viewBox="0 0 160 150" width="150" height="140" style="position:fixed;right:16px;bottom:74px;z-index:99996;display:none;filter:drop-shadow(0 4px 10px rgba(0,0,0,.3))">
    <path d="M30 40c-18 8-24 36-14 58 7 3 15-2 18-10 3-15 5-33 6-48z" fill="#a86e3b"/>
    <path d="M130 40c18 8 24 36 14 58-7 3-15-2-18-10-3-15-5-33-6-48z" fill="#a86e3b"/>
    <ellipse cx="80" cy="70" rx="48" ry="46" fill="#e9c48f"/>
    <ellipse cx="80" cy="92" rx="25" ry="18" fill="#f7e6c8"/>
    <ellipse id="__eL" cx="62" cy="64" rx="5" ry="5.5" fill="#2b2118"/>
    <ellipse id="__eR" cx="98" cy="64" rx="5" ry="5.5" fill="#2b2118"/>
    <ellipse cx="80" cy="84" rx="7.5" ry="5" fill="#2b2118"/>
    <ellipse id="__mouth" cx="80" cy="97" rx="7" ry="1.2" fill="#7a3b2e"/>
    <circle cx="132" cy="126" r="17" fill="#cdeb3b"/>
    <path d="M118 119c8 5 20 5 28 0M118 133c8-5 20-5 28 0" stroke="#fff" stroke-width="2.6" fill="none"/>
  </svg>`;
  document.body.appendChild(ov);
  let shown = null;
  function render(c) {
    const el = document.getElementById('__card');
    const ban = document.getElementById('__ban');
    if (c && c.kind === 'banner') { ban.textContent = c.text; ban.style.display = 'block'; el.style.display = 'none'; return; }
    ban.style.display = 'none';
    if (!c) { el.style.display = 'none'; return; }
    let h = '';
    if (c.kind === 'big') h = `<div class="in"><div class="big">${esc(c.big)}</div><div class="lab">${esc(c.label)}</div><div class="src">measured: ${esc(c.src)}</div></div>`;
    if (c.kind === 'vs') h = `<div class="in vs"><div class="col"><h3 style="color:#9fb0c0">${esc(c.lt)}</h3>${c.left.map((x) => `<div>✕ ${esc(x)}</div>`).join('')}</div><div class="col us"><h3>Fetch</h3>${c.right.map((x) => `<div>✓ ${esc(x)}</div>`).join('')}</div></div>`;
    if (c.kind === 'cta') h = `<div class="in"><div class="ttl">Fetch</div><div class="tag">Your repeat tasks, handled.</div><div class="btn">▶ Try it live</div><div class="url">${esc(c.url)}</div><div class="fine">Free and open source (MIT). Runs in your browser, nothing to install.</div><div class="close2">Less repeating. More living.</div></div>`;
    el.innerHTML = h;
    el.style.display = 'flex';
  }
  function tick() {
    const t = (Date.now() - T0) / 1000;
    const cap = CAPS.find((c) => t >= c[0] && t < c[1]);
    const ce = document.getElementById('__cap');
    ce.style.display = cap ? 'block' : 'none';
    if (cap) ce.textContent = cap[2];
    const tag = CARDS.find((c) => c.kind === 'tag' && t >= c.s && t < c.e);
    const te = document.getElementById('__tag');
    te.style.display = tag ? 'block' : 'none';
    if (tag) { te.innerHTML = `<b>✓ Safety ${tag.n}/4</b> ${esc(tag.text)}`; te.style.opacity = Math.min(1, (t - tag.s) / 0.3); }
    const card = CARDS.find((c) => c.kind !== 'tag' && t >= c.s && t < c.e) || null;
    if (card !== shown) { shown = card; render(card); }
    if (card) {
      const p = Math.min(1, Math.max(0, (t - card.s) / 0.5));
      const back = 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);
      if (card.kind === 'banner') document.getElementById('__ban').style.transform = `translateY(${(1 - Math.min(1, p * 1.4)) * -100}%)`;
      else { const i = document.querySelector('#__card .in'); if (i) { i.style.opacity = Math.min(1, p * 1.6); i.style.transform = `scale(${0.85 + 0.15 * back})`; } }
    }
    if (card && card.kind === 'vs') {
      document.querySelectorAll('#__card .col div').forEach((d, i) => {
        const k = i % 4, col = i < 4 ? 0 : 1;
        const q = Math.min(1, Math.max(0, (t - card.s - 0.6 - k * 1.9 - col * 0.6) / 0.35));
        d.style.opacity = q;
        d.style.transform = `translateX(${(1 - q) * -14}px)`;
      });
    }
    const dog = document.getElementById('__dog');
    dog.style.display = t >= FROM ? 'block' : 'none';
    const a = ENV[Math.max(0, Math.floor(t * FPS))] || 0;
    document.getElementById('__mouth').setAttribute('ry', a > 0.12 ? String(1.5 + a * 7) : '1.2');
    const blink = (t % 4.7) < 0.12;
    for (const id of ['__eL', '__eR']) document.getElementById(id).setAttribute('ry', blink ? '0.8' : '5.5');
    requestAnimationFrame(tick);
  }
  tick();
})();
