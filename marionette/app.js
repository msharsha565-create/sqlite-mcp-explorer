/* Page: picks a market, runs the engine on it, and draws everything. */
{
  const { Engine, FINGERS, defaults, candles } = Bot, { LiveFeed, SimFeed } = Feeds;
  const $ = id => document.getElementById(id), reserved = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = s => String(s).replace(/[&<>"']/g, c => reserved[c]);
  const store = { get(k) { try { return JSON.parse(localStorage.getItem('marionette.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('marionette.' + k, JSON.stringify(v)); } catch { /* storage off */ } } };
  const usd = (n, d = 2) => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sgn = (n, d) => (n >= 0 ? '+' : '') + usd(n, d), pct = (n, d = 1) => (n >= 0 ? '+' : '') + n.toFixed(d) + '%', cls = n => Math.abs(n) < .005 ? 'dim' : n > 0 ? 'up' : 'down';
  const big = n => n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + n.toFixed(0);
  const hm = (t, s) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: s ? '2-digit' : undefined });
  const age = ms => ms < 36e5 ? Math.max(0, Math.round(ms / 6e4)) + 'm' : ms < 864e5 ? Math.round(ms / 36e5) + 'h' : Math.round(ms / 864e5) + 'd';
  const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) % 360; return h; };
  const tok = s => `<i class="tok" style="background:hsl(${hue(s)} 55% 38%);font-style:normal">${esc([...s][0] || '?')}</i>`;
  const put = (el, h) => { if (el._h !== h) { const k = el.contains(document.activeElement) && document.activeElement.dataset.k; el.innerHTML = el._h = h; if (k) el.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true }); } };

  /* ---------- state ---------- */
  const saved = store.get('cfg'), base = defaults();
  let cfg = saved && saved.f?.length === 10 ? { ...base, ...saved } : base;
  let mode, feed, eng, running = true, sel = null, tf = 1, speed = 5, err = null, busy = false, epoch = 0, bars = null, barsFor = '', dirty = true, pointer = false, cross = null, lastOk = 0;
  let C = {};
  const heldIds = () => eng.s.fingers.filter(f => f.pos).map(f => f.pos.id);
  const now = () => mode === 'sim' ? feed.t : Date.now();

  function start(m) {
    epoch++; mode = m; err = null; busy = false; sel = null; bars = null; barsFor = ''; lastOk = 0;
    if (m === 'sim') {
      feed = new SimFeed(Date.now() % 2 ** 31, Date.now() - 4 * 36e5); eng = new Engine(cfg);
      for (let k = 0; k < 720; k++) feed.step();                       // an hour of market first
      for (let k = 0; k < 2160; k++) eng.update(feed.step(heldIds()), feed.t); // then three hours of trading
    } else { feed = new LiveFeed(); const s = store.get('live'); eng = new Engine(cfg, s?.fingers?.length === 10 ? s : null); pollLive(); }
    dirty = true;
  }
  async function pollLive() {
    if (mode !== 'live' || busy || !running) return;
    busy = true; const my = epoch;
    try {
      const q = await feed.poll(heldIds()); if (my !== epoch) return;
      if (running) eng.update(q, Date.now());
      err = null; lastOk = Date.now(); store.set('live', eng.s);
    } catch (e) {
      if (my !== epoch) return;
      err = e;
      if (!lastOk && !eng.s.n && !heldIds().length) { start('sim'); err = e; }
    }
    busy = false; dirty = true;
  }
  setInterval(pollLive, 5000);
  let owed = 0, last = performance.now();
  setInterval(() => { // simulated clock: one step is five seconds of market
    const t = performance.now(), d = Math.min(2000, t - last); last = t;
    if (mode !== 'sim' || !running) return;
    owed += d * speed / 5000;
    while (owed >= 1) { owed--; eng.update(feed.step(heldIds()), feed.t); dirty = true; }
  }, 80);

  /* ---------- views ---------- */
  const views = ['strings', 'pools', 'wallets', 'rules', 'history']; let view = 'strings';
  function route() {
    view = views.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'strings';
    for (const v of views) $('v-' + v).hidden = v !== view;
    document.querySelectorAll('nav a').forEach(a => a.hash === '#' + view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    dirty = true; scrollTo(0, 0);
  }
  addEventListener('hashchange', route);

  const verdict = p => eng.screen(p);
  const poolBtn = (id, sym, k) => `<button data-sel="${esc(id)}" data-k="${k + esc(id)}">${tok(sym)} ${esc(sym)}</button>`;

  function render() {
    dirty = false;
    const s = eng.s, st = eng.stats(), t = now(), P = [...eng.pools.values()];
    if (!sel || !eng.pools.has(sel)) sel = heldIds()[0] || s.trades.find(x => eng.pools.has(x.id))?.id || P.sort((a, b) => !!verdict(a) - !!verdict(b) || b.vol1 - a.vol1)[0]?.id || null;
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    document.querySelectorAll('[data-speed]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.speed === speed));
    document.querySelectorAll('[data-tf]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.tf === tf));
    $('speed').hidden = mode !== 'sim'; $('run').textContent = running ? 'Pause bot' : 'Resume bot';
    const n = $('notice'), msg = err ? (mode === 'sim' ? 'Live market data can’t be reached from here, so this is an invented market with play money. <button class="btn" data-mode="live">Try live again</button>' : `Live quotes stopped (${esc(err.message)}). Trading is on hold and retrying every 5 seconds.`)
      : mode === 'live' && !lastOk ? 'Connecting to live Solana pools…' : '';
    n.hidden = !msg; put(n, msg);
    ({ strings, pools, wallets, rules: () => {}, history })[view](s, st, t, P);
  }

  function strings(s, st, t, P) {
    const d = st.total - st.start;
    $('ballabel').textContent = `Paper balance, ${mode === 'sim' ? 'simulated market' : 'live market'}, from ${usd(st.start)}`;
    $('bal').textContent = usd(st.total); $('balchg').textContent = sgn(d); $('balchg').className = cls(d);
    put($('kpis'), [['Won', `${st.won}/${st.n}`], ['Win rate', st.rate === null ? '–' : st.rate.toFixed(0) + '%'], ['Holding', st.holding + '/10'], ['Volume', big(s.volume)],
      ['Best trade', st.best === null ? '–' : sgn(st.best)], ['Average hold', st.avgHold === null ? '–' : st.avgHold.toFixed(1) + 'm'], ['Pools watched', P.length], ['Pool checks', s.checks.toLocaleString('en-US')]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join(''));
    $('held').textContent = `10 fingers, ${st.holding} holding`;

    s.fingers.forEach((f, i) => { // one persistent card per finger, moved by the animation loop
      const c = cards[i]; c.hidden = !f.pos; if (!f.pos) return;
      const p = eng.pools.get(f.pos.id), v = eng.value(f.pos), g = (v / f.pos.spend - 1) * 100;
      c.dataset.sel = f.pos.id; c.classList.toggle('sel', f.pos.id === sel); c.dataset.tip = `${FINGERS[i].id} ${FINGERS[i].name}\nBought ${hm(f.pos.t)}, ${usd(f.pos.spend)}\nSells at +${cfg.f[i].tp}% or -${cfg.f[i].sl}%`;
      put(c, `<span class="s">${tok(f.pos.sym)}${esc(f.pos.sym)}</span>${mini(p, f.pos)}<b class="${cls(g)}">${pct(g)}</b><small>${sgn(v - f.pos.spend)}</small>`);
    });
    const newest = [...P].sort((a, b) => b.created - a.created).slice(0, 10), look = lookId();
    put($('strip'), newest.map(p => { const bad = verdict(p); return `<button class="chip ${bad ? 'bad' : ''} ${p.id === look ? 'look' : ''}" data-sel="${esc(p.id)}" data-k="n${esc(p.id)}" data-tip="${esc(p.sym)}, ${age(t - p.created)} old\n${big(p.liq)} liquidity"><b>${esc(p.sym)}</b><br><span class="${bad ? 'down' : 'up'}">${bad || 'passes'}</span></button>`; }).join(''));

    const by = s.fingers.map((f, i) => { const tr = s.trades.filter(x => x.i === i); return { f, i, n: tr.length, w: tr.filter(x => x.pnl > 0).length, pnl: tr.reduce((a, x) => a + x.pnl, 0) }; });
    const m = Math.max(1, ...by.map(x => Math.abs(x.pnl)));
    put($('fingers'), by.map(({ f, i, n, w, pnl }) => { const L = Math.abs(pnl) / m * 50; return `<button class="fr ${cfg.f[i].on ? '' : 'off'}" data-k="f${i}" ${f.pos ? `data-sel="${esc(f.pos.id)}"` : ''} data-tip="${FINGERS[i].about}\n${w} of ${n} trades won"><b>${FINGERS[i].id}</b><span>${FINGERS[i].name}</span><span class="track"><i class="${pnl < 0 ? 'neg' : ''}" style="width:${L}%;left:${pnl < 0 ? 50 - L : 50}%"></i></span><span class="dim">${w}/${n}</span><span class="${cls(pnl)}">${sgn(pnl)}</span></button>`; }).join(''));

    const coin = new Map(), add = (id, sym, v) => { const c = coin.get(id) || { id, sym, v: 0 }; c.v += v; coin.set(id, c); };
    s.trades.forEach(x => add(x.id, x.sym, x.pnl)); s.fingers.forEach(f => f.pos && add(f.pos.id, f.pos.sym, eng.value(f.pos) - f.pos.spend));
    const top = [...coin.values()].sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 14).sort((a, b) => b.v - a.v);
    const hi = Math.max(.01, ...top.map(x => x.v)), lo = Math.max(0, ...top.map(x => -x.v)), room = 300 - 24 - 20 - (lo ? 20 : 0), k = room / (hi + lo), zero = 20 + hi * k;
    put($('coins'), top.length ? top.map(x => { const h = Math.max(2, Math.abs(x.v) * k), neg = x.v < 0; return `<button class="col" data-sel="${esc(x.id)}" data-k="c${esc(x.id)}" data-tip="${esc(x.sym)}\n${sgn(x.v)}" aria-label="${esc(x.sym)} ${sgn(x.v)}"><i class="${neg ? 'neg' : ''}" style="height:${h}px;top:${neg ? zero + 1 : zero - h}px"></i><span style="top:${neg ? zero + h + 1 : zero - h - 19}px">${usd(x.v, 0)}</span>${tok(x.sym)}</button>`; }).join('') : '<p class="empty">No trades yet. Coins appear here after the first buy.</p>');

    $('filled').textContent = s.orders.filter(o => o.side !== 'Skip').length + ' filled';
    put($('orders'), s.orders.length ? `<table><tr><th>Time</th><th>Side</th><th>Coin</th><th class="n">Amount</th><th class="n">P&amp;L</th></tr>${s.orders.slice(0, 8).map(o => `<tr class="${o.side === 'Skip' ? 'skip' : ''}"><td>${hm(o.t, 1)}</td><td class="${o.side === 'Buy' ? 'up' : o.side === 'Sell' ? 'down' : ''}">${o.side}</td><td>${esc(o.sym)}</td>${o.side === 'Skip' ? `<td class="n" colspan="2">${o.note}</td>` : `<td class="n">${usd(o.amount)}</td><td class="n ${o.pnl === undefined ? '' : cls(o.pnl)}">${o.pnl === undefined ? '–' : sgn(o.pnl)}</td>`}</tr>`).join('')}</table>` : '<p class="empty">Waiting for the first signal.</p>');
    coinPanel(s, t); equity();
  }

  function mini(p, pos) {
    if (!p) return '<svg></svg>';
    const c = candles(p.hist, mode === 'sim' ? 12e4 : 3e4, 18); if (!c.length) return '<svg></svg>';
    const hi = Math.max(pos.entry, ...c.map(x => x[2])), lo = Math.min(pos.entry, ...c.map(x => x[3])), y = v => (1 + 28 * (1 - (v - lo) / (hi - lo || 1))).toFixed(1);
    return `<svg viewBox="0 0 90 30" preserveAspectRatio="none" aria-hidden="true"><path d="M0 ${y(pos.entry)}H90" stroke="var(--dim)" stroke-width=".7" stroke-dasharray="2 2"/>${c.map((x, i) => { const u = x[4] >= x[1], a = y(Math.max(x[1], x[4])), b = y(Math.min(x[1], x[4])), X = i * 5 + 2.5; return `<path d="M${X} ${y(x[2])}V${y(x[3])}" stroke="var(--${u ? 'up' : 'down'})" stroke-width=".8"/><rect x="${X - 1.6}" y="${a}" width="3.2" height="${Math.max(.8, b - a)}" fill="var(--${u ? 'up' : 'down'})"/>`; }).join('')}</svg>`;
  }

  function coinPanel(s, t) {
    const p = eng.pools.get(sel);
    if (!p) { put($('coinhead'), '<p class="empty">Pick a coin once quotes arrive.</p>'); return; }
    const own = s.fingers.findIndex(f => f.pos?.id === p.id), cell = (a, b, c = '') => `<div><small>${a}</small><span class="${c}">${b}</span></div>`;
    const closed = s.trades.filter(x => x.id === p.id).reduce((a, x) => a + x.pnl, 0);
    put($('coinhead'), `<div class="t">${tok(p.sym)}${esc(p.sym)}<span class="dim">/${mode === 'sim' ? 'USD' : 'SOL'}</span></div>` + cell('Market cap', big(p.mcap)) + cell('1h', pct(p.chg1), cls(p.chg1)) + cell('Liquidity', big(p.liq)) + cell('Volume 1h', big(p.vol1)) + cell('Buys / sells 1h', `${Math.round(p.buys1)} / ${Math.round(p.sells1)}`) + cell('Closed P&amp;L', sgn(closed), cls(closed)) + cell('Held by', own < 0 ? 'nobody' : FINGERS[own].id + ' ' + FINGERS[own].name));
    // A constant-product pool has no order book; this is the dollar size that would move price each step.
    const step = q => p.liq / 2 * Math.abs(Math.sqrt(1 + q / 100) - 1), qs = [10, 8, 6, 4, 2, 1], mx = step(-10);
    const row = (q, c) => `<div class="${c}"><i style="width:${step(q) / mx * 100}%"></i><span>${big(p.mcap * (1 + q / 100))}</span><span>${big(step(q))}</span></div>`;
    put($('depth'), `<div class="dim"><span>Market cap</span><span>Size</span></div>${qs.map(q => row(q, 'b')).join('')}<div class="mid">${big(p.mcap)}</div>${qs.slice().reverse().map(q => row(-q, 'a')).join('')}<p>Trade size that would move the price there, estimated from liquidity</p>`);
    const key = sel + tf;
    if (mode === 'live' && (barsFor !== key || t - bars?.t > 60e3)) {
      if (barsFor !== key) bars = null; barsFor = key; const my = key; bars = { t, d: bars?.d };
      feed.candles(sel, tf).then(d => { if (barsFor === my) { bars = { t, d }; dirty = true; } }).catch(() => { delete feed.bars?.[my]; if (barsFor === my) bars.t = t - 45e3; /* retry in 15 seconds; until then the chart uses quotes seen so far */ });
    }
    chart(p, s);
  }
  function series(p) {
    const ms = tf * 6e4, own = candles(p.hist, ms, 80); if (mode === 'sim' || !bars?.d?.length) return own;
    const m = new Map(bars.d.map(b => [b[0], b]));
    for (const c of own) { const b = m.get(c[0]); m.set(c[0], b ? [b[0], b[1], Math.max(b[2], c[2]), Math.min(b[3], c[3]), c[4], b[5]] : c); }
    return [...m.values()].sort((a, b) => a[0] - b[0]).slice(-80);
  }
  function fit(cv) { const w = cv.clientWidth, h = cv.clientHeight, r = devicePixelRatio || 1; if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); } const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h]; }

  function chart(p, s) {
    const [g, W, H] = fit($('chart')), c = series(p); if (!c.length || W < 50) return;
    const f = p.mcap / p.price || 1, R = W - 62, vh = 46, B = H - 22, bot = B - vh - 10, held = s.fingers.find(x => x.pos?.id === p.id)?.pos;
    let hi = Math.max(...c.map(x => x[2])), lo = Math.min(...c.map(x => x[3])); if (held) { hi = Math.max(hi, held.entry); lo = Math.min(lo, held.entry); } const pad = (hi - lo || hi * .01) * .08; hi += pad; lo -= pad;
    const bw = R / Math.max(30, c.length), x = i => (i + .5) * bw, y = v => 6 + (bot - 6) * (1 - (v - lo) / (hi - lo)), vm = Math.max(1e-9, ...c.map(q => q[5]));
    g.font = '13px Geist,system-ui,sans-serif'; g.textBaseline = 'middle'; g.lineWidth = 1;
    for (let k = 0; k < 5; k++) { const v = lo + (hi - lo) * (k + .5) / 5, Y = Math.round(y(v)) + .5; g.strokeStyle = C.line; g.beginPath(); g.moveTo(0, Y); g.lineTo(R, Y); g.stroke(); if (Math.abs(Y - y(c[c.length - 1][4])) > 19) { g.fillStyle = C.dim; g.fillText(big(v * f), R + 6, Y); } }
    const every = Math.ceil(80 / bw); g.textAlign = 'center'; c.forEach((q, i) => { if (i % every === Math.floor(every / 2) && x(i) > 20 && x(i) < R - 20) { g.fillStyle = C.dim; g.fillText(hm(q[0]), x(i), H - 8); } });
    c.forEach((q, i) => {
      const u = q[4] >= q[1]; g.fillStyle = g.strokeStyle = u ? C.up : C.down; const X = x(i), w = Math.max(1.5, Math.min(12, bw * .64));
      g.beginPath(); g.moveTo(X, y(q[2])); g.lineTo(X, y(q[3])); g.stroke(); const a = y(Math.max(q[1], q[4])), b = y(Math.min(q[1], q[4])); g.fillRect(X - w / 2, a, w, Math.max(1, b - a));
      g.globalAlpha = .35; const h = q[5] / vm * vh; g.fillRect(X - w / 2, B - h, w, h); g.globalAlpha = 1;
    });
    for (const [n, col] of [[7, C.amber], [20, C.blue]]) { g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); let on = 0; for (let i = n - 1; i < c.length; i++) { let a = 0; for (let k = 0; k < n; k++) a += c[i - k][4]; g[on++ ? 'lineTo' : 'moveTo'](x(i), y(a / n)); } g.stroke(); }
    const at = t => c.findIndex((q, i) => t >= q[0] && (i === c.length - 1 || t < c[i + 1][0]));
    if (held) { const Y = y(held.entry); g.strokeStyle = C.ink; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, Y); g.lineTo(R, Y); g.stroke(); g.setLineDash([]); g.textAlign = 'left'; const l = 'entry ' + big(held.entry * f); g.fillStyle = C.card; g.fillRect(0, Y - 19, g.measureText(l).width + 6, 17); g.fillStyle = C.ink; g.fillText(l, 3, Y - 10); }
    const mark = (t, v, l) => { const i = at(t); if (i < 0) return; const X = x(i), Y = y(v); if (Y < 0 || Y > bot + 8) return; g.fillStyle = l === 'B' ? C.up : C.down; g.strokeStyle = C.card; g.lineWidth = 2; g.beginPath(); g.arc(X, Y, 9, 0, 7); g.fill(); g.stroke(); g.fillStyle = C.card; g.textAlign = 'center'; g.font = '700 11px Geist,sans-serif'; g.fillText(l, X, Y + .5); };
    s.trades.filter(q => q.id === p.id).forEach(q => { mark(q.tIn, q.entry, 'B'); mark(q.tOut, q.exit, 'S'); }); if (held) mark(held.t, held.entry, 'B');
    const Y = y(c[c.length - 1][4]); g.fillStyle = C.ink; g.fillRect(R, Y - 10, 62, 20); g.fillStyle = C.card; g.textAlign = 'left'; g.font = '600 13px Geist,sans-serif'; g.fillText(big(c[c.length - 1][4] * f), R + 5, Y + .5);
    let q = c[c.length - 1];
    if (cross !== null) { const i = Math.max(0, Math.min(c.length - 1, Math.floor(cross / bw))); q = c[i]; g.strokeStyle = C.dim; g.lineWidth = 1; g.beginPath(); g.moveTo(x(i), 0); g.lineTo(x(i), B); g.stroke(); }
    $('ohlc').textContent = `${hm(q[0])}  O ${big(q[1] * f)}  H ${big(q[2] * f)}  L ${big(q[3] * f)}  C ${big(q[4] * f)}`;
  }
  let eqx = null;
  function equity() {
    const [g, W, H] = fit($('eq')), e = eng.s.equity; if (e.length < 2 || W < 40) return;
    const v = e.map(q => q[1]), hi = Math.max(eng.s.start, ...v), lo = Math.min(eng.s.start, ...v), t0 = e[0][0], tw = e[e.length - 1][0] - t0 || 1, x = t => (t - t0) / tw * (W - 6) + 1, y = q => 6 + (H - 12) * (1 - (q - lo) / (hi - lo || 1)), col = v[v.length - 1] >= eng.s.start ? C.up : C.down;
    g.strokeStyle = C.dim; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(0, y(eng.s.start)); g.lineTo(W, y(eng.s.start)); g.stroke(); g.setLineDash([]);
    const line = () => { g.beginPath(); e.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](x(q[0]), y(q[1]))); }; line(); g.lineTo(x(e[e.length - 1][0]), y(eng.s.start)); g.lineTo(x(t0), y(eng.s.start)); g.globalAlpha = .13; g.fillStyle = col; g.fill(); g.globalAlpha = 1; g.strokeStyle = col; g.lineWidth = 2; g.lineJoin = 'round'; line(); g.stroke();
    if (eqx !== null) { const q = e.reduce((a, b) => Math.abs(x(b[0]) - eqx) < Math.abs(x(a[0]) - eqx) ? b : a); g.fillStyle = C.ink; g.beginPath(); g.arc(x(q[0]), y(q[1]), 4, 0, 7); g.fill(); return `${hm(q[0])}\n${usd(q[1])}`; }
  }

  function pools(s, st, t, P) {
    const q = $('q').value.trim().toLowerCase(), ok = $('okonly').checked, held = new Map(s.fingers.map((f, i) => [f.pos?.id, FINGERS[i].id]));
    const rows = P.filter(p => (p.sym + p.name).toLowerCase().includes(q) && (!ok || !verdict(p))).sort((a, b) => b.vol1 - a.vol1);
    put($('pooltable'), rows.length ? `<table><tr><th>Coin</th><th>Safety check</th><th>Held by</th><th class="n">Market cap</th><th class="n">5m</th><th class="n">1h</th><th class="n">Liquidity</th><th class="n">Volume 1h</th><th class="n">Buys / sells 1h</th><th class="n">Age</th></tr>${rows.map(p => { const b = verdict(p); return `<tr><td>${poolBtn(p.id, p.sym, 'p')}</td><td class="${b ? 'down' : 'up'}">${b || 'passes'}</td><td>${held.get(p.id) || '–'}</td><td class="n">${big(p.mcap)}</td><td class="n ${cls(p.chg5)}">${pct(p.chg5)}</td><td class="n ${cls(p.chg1)}">${pct(p.chg1)}</td><td class="n">${big(p.liq)}</td><td class="n">${big(p.vol1)}</td><td class="n">${Math.round(p.buys1)} / ${Math.round(p.sells1)}</td><td class="n">${age(t - p.created)}</td></tr>`; }).join('')}</table>` : '<p class="empty">No pools match. Clear the search or the filter.</p>');
  }
  function wallets(s) {
    put($('walletgrid'), s.fingers.map((f, i) => { const v = eng.equityOf(f), d0 = s.start / 10, d = v - d0, tr = s.trades.filter(x => x.i === i); return `<div class="panel w ${cfg.f[i].on ? '' : 'off'}"><h2>${FINGERS[i].id} ${FINGERS[i].name}</h2><div class="v">${usd(v)}</div><span class="${cls(d)}">${sgn(d)} (${pct(d / d0 * 100)})</span><p>${FINGERS[i].about}.</p><dl><dt>Cash</dt><dd>${usd(f.cash)}</dd><dt>Holding</dt><dd>${f.pos ? esc(f.pos.sym) : cfg.f[i].on ? 'nothing' : 'switched off'}</dd><dt>Trades won</dt><dd>${tr.filter(x => x.pnl > 0).length} of ${tr.length}</dd></dl>${f.pos ? `<div class="tools"><button class="btn" data-close="${i}" data-k="w${i}">Sell now</button></div>` : ''}</div>`; }).join(''));
  }
  const histRows = () => eng.s.trades.filter(x => ($('hf').value === '' || x.i === +$('hf').value) && (!$('hr').value || ($('hr').value === 'w') === (x.pnl > 0)));
  function history() {
    const r = histRows(), sum = r.reduce((a, x) => a + x.pnl, 0); $('histlead').textContent = `${r.length} closed trades, ${sgn(sum)} in total${r.length > 300 ? '. Showing the latest 300.' : '.'}`;
    put($('histtable'), r.length ? `<table><tr><th>Closed</th><th>Finger</th><th>Coin</th><th>Reason</th><th class="n">Held</th><th class="n">Spent</th><th class="n">Result</th><th class="n">P&amp;L</th></tr>${r.slice(0, 300).map(x => `<tr><td>${hm(x.tOut, 1)}</td><td>${FINGERS[x.i].id} ${FINGERS[x.i].name}</td><td>${tok(x.sym)} ${esc(x.sym)}</td><td>${x.why}</td><td class="n">${age(x.tOut - x.tIn)}</td><td class="n">${usd(x.spend)}</td><td class="n ${cls(x.pct)}">${pct(x.pct)}</td><td class="n ${cls(x.pnl)}">${sgn(x.pnl)}</td></tr>`).join('')}</table>` : '<p class="empty">No closed trades match yet.</p>');
  }

  /* ---------- rules form ---------- */
  const G = [['start', 'Deposit per finger ($)', 10, 1e5], ['size', 'Wallet used per trade (%)', 5, 100], ['minLiq', 'Minimum liquidity ($)', 0, 1e8], ['minVol', 'Minimum 1h volume ($)', 0, 1e8]];
  function form() {
    $('globals').innerHTML = G.map(([k, l, a, b]) => `<label>${l}<input type="number" id="g-${k}" data-g="${k}" min="${a}" max="${b}" step="any" value="${cfg[k]}"></label>`).join('');
    $('ruletable').innerHTML = `<table><tr><th>On</th><th>Finger</th><th>What it does</th><th>Take profit %</th><th>Stop loss %</th><th>Time limit, min</th></tr>${FINGERS.map((f, i) => `<tr><td><input type="checkbox" id="on${i}" data-i="${i}" data-f="on" aria-label="${f.name} on" ${cfg.f[i].on ? 'checked' : ''}></td><td><b>${f.id}</b> ${f.name}</td><td class="dim">${f.about}</td>${[['tp', 1, 1000], ['sl', 1, 100], ['hold', 1, 1440]].map(([k, a, b]) => `<td><input type="number" id="${k}${i}" data-i="${i}" data-f="${k}" min="${a}" max="${b}" step="any" value="${cfg.f[i][k]}" aria-label="${f.name} ${{ tp: 'take profit', sl: 'stop loss', hold: 'time limit' }[k]}"></td>`).join('')}</tr>`).join('')}</table>`;
  }
  $('form').addEventListener('submit', e => e.preventDefault());
  $('form').addEventListener('change', e => {
    const x = e.target, d = x.dataset;
    if (x.type === 'number' && (x.value === '' || !x.checkValidity())) { $('ruleinfo').textContent = `Not saved: enter a number from ${x.min} to ${x.max}.`; return; }
    if (d.g) cfg[d.g] = +x.value; else cfg.f[d.i][d.f] = d.f === 'on' ? x.checked : +x.value;
    store.set('cfg', cfg); $('ruleinfo').textContent = 'Saved.'; dirty = true;
  });
  let armed = 0;
  $('reset').onclick = () => {
    if (Date.now() - armed > 5000) { armed = Date.now(); $('reset').textContent = 'Press again to erase all trades'; setTimeout(() => { $('reset').textContent = 'Reset all wallets'; }, 5000); return; }
    armed = 0; eng.s = eng.blank(); if (mode === 'live') store.set('live', eng.s); $('ruleinfo').textContent = 'All wallets reset.'; $('reset').textContent = 'Reset all wallets'; dirty = true;
  };
  $('defaults').onclick = () => { cfg = eng.cfg = defaults(); store.set('cfg', cfg); form(); $('ruleinfo').textContent = 'Default rules restored.'; dirty = true; };
  $('csv').onclick = async () => {
    const q = v => { v = String(v); if (/^[=+\-@\t]/.test(v) && isNaN(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const t = ['opened,closed,finger,coin,reason,spent,pnl,pct', ...histRows().map(x => [new Date(x.tIn).toISOString(), new Date(x.tOut).toISOString(), FINGERS[x.i].name, x.sym, x.why, x.spend.toFixed(2), x.pnl.toFixed(2), x.pct.toFixed(2)].map(q).join(','))].join('\n');
    try { await navigator.clipboard.writeText(t); $('csv').textContent = 'Copied'; } catch { $('csv').textContent = 'Copy was blocked'; }
    setTimeout(() => { $('csv').textContent = 'Copy as CSV'; }, 1800);
  };
  $('hf').innerHTML = '<option value="">All fingers</option>' + FINGERS.map((f, i) => `<option value="${i}">${f.id} ${f.name}</option>`).join('');
  for (const k of ['hf', 'hr', 'okonly']) $(k).onchange = () => { dirty = true; }; $('q').oninput = () => { dirty = true; };

  /* ---------- pointer ---------- */
  addEventListener('pointerdown', () => { pointer = true; }, true); for (const k of ['pointerup', 'pointercancel']) addEventListener(k, () => setTimeout(() => { pointer = false; }), true);
  addEventListener('click', e => {
    const b = e.target.closest?.('button'); if (!b) return; const d = b.dataset;
    if (d.mode) { if (d.mode !== mode || err) start(d.mode); } else if (d.speed) speed = +d.speed; else if (d.tf) tf = +d.tf;
    else if (d.close) { const f = eng.s.fingers[d.close]; if (f.pos && now() - (eng.pools.get(f.pos.id)?.at || 0) < 6e4) { eng.sell(+d.close, now(), 'sold by hand'); if (mode === 'live') store.set('live', eng.s); } }
    else if (d.sel) { sel = d.sel; if (view !== 'strings') { location.hash = 'strings'; setTimeout(() => $('coinhead').scrollIntoView({ block: 'center' }), 60); } }
    else if (b.id === 'run') running = !running; else return;
    dirty = true;
  });
  const tip = (txt, e) => { const T = $('tip'); T.hidden = !txt; if (!txt) return; T.textContent = txt; T.style.left = Math.min(e.clientX + 14, innerWidth - T.offsetWidth - 8) + 'px'; T.style.top = Math.min(e.clientY + 14, innerHeight - T.offsetHeight - 8) + 'px'; };
  addEventListener('pointermove', e => { const over = e.target.closest?.('[data-tip]'); eqx = e.target.id === 'eq' ? e.offsetX : null; tip(eqx !== null ? equity() : over?.dataset.tip, e); if (eqx === null && view === 'strings' && $('eq')._on) equity(); $('eq')._on = eqx !== null; });
  document.addEventListener('pointerleave', () => tip());
  $('chart').onpointermove = e => { cross = e.offsetX; const p = eng.pools.get(sel); if (p) chart(p, eng.s); }; $('chart').onpointerleave = () => { cross = null; dirty = true; };

  /* ---------- animation ---------- */
  const cards = FINGERS.map((f, i) => { const b = document.createElement('button'); b.className = 'pos'; b.hidden = true; b.dataset.k = 'pos' + i; $('cards').append(b); return b; });
  // One idle finger at a time reaches down to inspect a new pool.
  const looker = () => { const idle = eng.s.fingers.map((f, i) => i).filter(i => !eng.s.fingers[i].pos && cfg.f[i].on); return running && idle.length ? idle[Math.floor(performance.now() / 3500) % idle.length] : -1; };
  const lookId = () => { const c = $('strip').children; return looker() >= 0 && c.length ? c[Math.floor(performance.now() / 3500 * 3) % c.length]?.dataset.sel : null; };
  const probe = document.createElement('i'); probe.hidden = true; document.body.append(probe);
  function palette() { const o = {}; for (const k of ['ink', 'dim', 'line', 'card', 'up', 'down', 'amber', 'blue', 'steel', 'steel2', 'edge']) { probe.style.color = `var(--${k})`; o[k] = getComputedStyle(probe).color; } if (o.ink !== C.ink) { C = o; dirty = true; } }
  let shown = 0, tick = 0;
  function frame(t) {
    if (t - tick > 500) { tick = t; palette(); $('clock').textContent = hm(now(), 1) + (mode === 'live' && feed.ms ? `, ${feed.ms} ms` : ''); }
    if (dirty && !pointer && t - shown > 400) { shown = t; render(); }
    if (view === 'strings') {
      const W = $('stage').clientWidth, li = looker(), id = lookId(), chip = [...$('strip').children].findIndex(c => c.dataset.sel === id);
      const items = eng.s.fingers.map((f, i) => { const fl = !f.pos && f.last && now() - f.last.t < (mode === 'sim' ? 1.2e5 : 15e3) ? f.last.pnl : null;
        return { held: !!f.pos, pct: f.pos ? (eng.value(f.pos) / f.pos.spend - 1) * 100 : 0, look: i === li && chip >= 0 ? 64 + (W - 78) * (chip + .5) / 10 : 0, flash: fl === null ? '' : sgn(fl), flashUp: fl >= 0 }; });
      Puppet.draw($('puppet'), W, C, t, items).forEach((l, i) => { if (l) { cards[i].style.width = l.w + 'px'; cards[i].style.transform = `translate(${l.x}px,${l.y}px) rotate(${l.r.toFixed(2)}deg)`; } });
    }
    requestAnimationFrame(frame);
  }
  addEventListener('resize', () => { dirty = true; });
  form(); palette(); route(); start(store.get('mode') || 'live');
  addEventListener('click', () => { if (!err) store.set('mode', mode); });
  { const b = $('stagescroll'); b.scrollLeft = (b.scrollWidth - b.clientWidth) / 2; }
  requestAnimationFrame(frame);
}
