/* Two sources of quotes with one shape:
   {id, sym, name, price, mcap, liq, vol5, vol1, buys5, sells5, buys1, sells1, chg5, chg1, created, at, hist} */
(function (root) {
  const num = x => { const n = Number(x); return Number.isFinite(n) ? n : 0; };

  /* ---------- Live: public DexScreener + GeckoTerminal endpoints, no key ---------- */
  const DEX = 'https://api.dexscreener.com', GECKO = 'https://api.geckoterminal.com/api/v2/networks/solana';
  const QUIET = new Set(['SOL', 'WSOL', 'USDC', 'USDT', 'USD1', 'PYUSD', 'JITOSOL', 'MSOL']);

  function fromDex(d, prev, t) {
    const price = num(d.priceUsd);
    if (!d.pairAddress || !price || QUIET.has(String(d.baseToken?.symbol).toUpperCase())) return null;
    const vol5 = num(d.volume?.m5), hist = prev ? prev.hist : [];
    hist.push([t, price, vol5 / 60]);
    if (hist.length > 3000) hist.splice(0, 500);
    return { id: d.pairAddress, sym: String(d.baseToken?.symbol || '?').slice(0, 14), name: String(d.baseToken?.name || ''),
      price, mcap: num(d.marketCap || d.fdv), liq: num(d.liquidity?.usd), vol5, vol1: num(d.volume?.h1),
      buys5: num(d.txns?.m5?.buys), sells5: num(d.txns?.m5?.sells), buys1: num(d.txns?.h1?.buys), sells1: num(d.txns?.h1?.sells),
      chg5: num(d.priceChange?.m5), chg1: num(d.priceChange?.h1), created: num(d.pairCreatedAt) || t, at: t, hist };
  }

  class LiveFeed {
    constructor(fetcher) { this.fetch = fetcher || ((...a) => fetch(...a)); this.ids = []; this.pools = new Map(); this.found = 0; this.bars = {}; this.ms = null; }
    async json(url) {
      const c = new AbortController(), k = setTimeout(() => c.abort(), 9000);
      try {
        const r = await this.fetch(url, { signal: c.signal, cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } finally { clearTimeout(k); }
    }
    async gecko(kind) { return ((await this.json(`${GECKO}/${kind}?page=1`)).data || []).map(d => d.attributes?.address); }
    async promoted() { // DexScreener's own list: the deepest pool of each token
      const top = await this.json(`${DEX}/token-boosts/top/v1`);
      const mints = top.filter(x => x.chainId === 'solana').slice(0, 30).map(x => x.tokenAddress), best = new Map();
      if (mints.length) for (const d of await this.json(`${DEX}/tokens/v1/solana/${mints.join(',')}`)) {
        const k = d.baseToken?.address, o = best.get(k);
        if (!o || num(d.liquidity?.usd) > num(o.liquidity?.usd)) best.set(k, d);
      }
      return [...best.values()].map(d => d.pairAddress);
    }
    // Three lists, so one being rate limited doesn't leave the bot blind. Returns false if any is missing.
    async discover() {
      const got = await Promise.allSettled([this.gecko('trending_pools'), this.promoted(), this.gecko('new_pools')]);
      const ids = got.flatMap(r => r.status === 'fulfilled' ? r.value.filter(Boolean) : []);
      if (!ids.length) throw new Error('No pools found');
      this.ids = [...new Set([...ids, ...this.ids])].slice(0, 90);
      return got.every(r => r.status === 'fulfilled');
    }
    async poll(held) {
      const t0 = Date.now();
      if (t0 - this.found > 60e3) {
        try { this.found = await this.discover() ? t0 : t0 - 35e3; } // a missing list is retried sooner
        catch (e) { if (!this.ids.length && !held.length) throw e; this.found = t0 - 30e3; }
      }
      const ids = [...new Set([...held, ...this.ids])].slice(0, 120), jobs = [];
      for (let k = 0; k < ids.length; k += 30) jobs.push(this.json(`${DEX}/latest/dex/pairs/solana/${ids.slice(k, k + 30).join(',')}`));
      const sent = Date.now(), res = await Promise.allSettled(jobs), t = Date.now();
      if (res.every(r => r.status === 'rejected')) throw res[0]?.reason || new Error('No quotes');
      this.ms = t - sent;
      const out = [];
      for (const r of res) if (r.status === 'fulfilled') for (const d of r.value.pairs || []) {
        const p = fromDex(d, this.pools.get(d.pairAddress), t);
        if (p) { this.pools.set(p.id, p); out.push(p); }
      }
      for (const [k, p] of this.pools) if (t - p.at > 3600e3) this.pools.delete(k);
      return out;
    }
    // Real candles for the open chart, kept for a minute because the endpoint is rate limited.
    async candles(id, min) {
      const key = id + min, c = this.bars[key];
      if (c && Date.now() - c.t < 60e3) return c.d;
      this.bars[key] = { t: Date.now(), d: c?.d || null };
      const path = min < 60 ? `minute?aggregate=${min}` : 'hour?aggregate=1';
      const j = await this.json(`${GECKO}/pools/${id}/ohlcv/${path}&limit=90&currency=usd`);
      const d = (j.data?.attributes?.ohlcv_list || []).map(r => [r[0] * 1000, ...r.slice(1).map(num)]).sort((a, b) => a[0] - b[0]);
      this.bars[key].d = d;
      return d;
    }
  }

  /* ---------- Simulated: an invented market, not tuned to make the bot win ---------- */
  const NAMES = ('MOONPIE BISCUIT OTTER NIMBUS PICKLE GIZMO WAFFLE COMET NOODLE BANDIT PUDDLE RADISH TOFU WALNUT ZIGGY MANGO ' +
    'PEBBLE ROCKET SPROUT TURNIP KOALA DOODLE FERRET GRAVY HICCUP IGLOO JELLO KIPPER LLAMA MUFFIN NACHO OYSTER PRETZEL QUOKKA ' +
    'RIPPLE SOCKS TACO UMBRA VELCRO WOMBAT YETI ZEPPO ACORN BONGO CLOVER DUMPLE').split(' ');
  function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  class SimFeed {
    constructor(seed, now) {
      this.r = rng(seed); this.t = now; this.n = 0; this.pools = new Map(); this.ms = null;
      for (let k = 0; k < 30; k++) this.spawn(this.r() * 5 * 864e5 + 36e5);
    }
    gauss() { return Math.sqrt(-2 * Math.log(1 - this.r())) * Math.cos(6.2832 * this.r()); }
    spawn(age) {
      const live = new Set([...this.pools.values()].map(p => p.sym));
      let sym; do sym = NAMES[Math.floor(this.r() * NAMES.length)]; while (live.has(sym));
      const mcap = Math.exp(Math.log(8e4) + this.r() * 4.6), supply = 1e9, price = mcap / supply;
      const liq = mcap * (0.06 + this.r() * 0.16), pace = liq * (0.0004 + this.r() * 0.0016);
      const p = { id: 'sim' + this.n++, sym, name: sym[0] + sym.slice(1).toLowerCase(), price, mcap, liq, supply, pace,
        vol5: pace * 60, vol1: pace * 720, buys5: 20, sells5: 20, buys1: 240, sells1: 240, chg5: 0, chg1: 0,
        created: this.t - age, at: this.t, hist: [], mu: 0, sig: 0.0025 + this.r() * 0.004, trap: this.r() < 0.12 };
      this.pools.set(p.id, p);
      return p;
    }
    step(held = []) { // five seconds of market
      this.t += 5000;
      const keep = new Set(held);
      for (const p of this.pools.values()) {
        if (this.r() < 1 / 240) p.mu = this.gauss() * 0.0003;           // a new mood about every 20 minutes
        let z = p.mu + p.sig * this.gauss();
        if (this.t - p.created < 216e5 && this.r() < 0.00006) { z -= 1.2; p.liq *= 0.3; } // young pools sometimes collapse
        const was = p.price;
        p.price *= Math.exp(z); p.mcap = p.price * p.supply; p.liq *= Math.exp(z / 2); p.at = this.t;
        const v = p.pace * Math.exp(this.gauss() * 0.7) * (1 + Math.abs(z) / p.sig);
        const trades = v / p.pace * 0.35, up = Math.min(0.9, Math.max(0.1, 0.5 + z / p.sig * 0.12 + p.mu * 300));
        const b = trades * up, s = p.trap ? 0 : trades * (1 - up), dec = (o, x, n) => o * (1 - 1 / n) + x;
        p.vol5 = dec(p.vol5, v, 60); p.vol1 = dec(p.vol1, v, 720);
        p.buys5 = dec(p.buys5, b, 60); p.sells5 = dec(p.sells5, s, 60);
        p.buys1 = dec(p.buys1, b, 720); p.sells1 = p.trap ? 0 : dec(p.sells1, s, 720);
        p.hist.push([this.t, p.price, v]);
        if (p.hist.length > 5000) p.hist.splice(0, 1000);
        const ago = n => p.hist[Math.max(0, p.hist.length - 1 - n)][1];
        p.chg5 = (p.price / ago(60) - 1) * 100; p.chg1 = (p.price / ago(720) - 1) * 100;
        if (!was) p.price = 1e-9;
      }
      if (this.r() < 1 / 36) { // a new pool about every 3 minutes; the smallest old one leaves
        this.spawn(0);
        const old = [...this.pools.values()].filter(p => !keep.has(p.id) && this.t - p.created > 36e5).sort((a, b) => a.liq - b.liq)[0];
        if (old && this.pools.size > 36) { this.pools.delete(old.id); old.at = 0; }
      }
      return [...this.pools.values()];
    }
  }

  const api = { LiveFeed, SimFeed, fromDex };
  if (typeof module !== 'undefined') module.exports = api; else root.Feeds = api;
})(typeof self !== 'undefined' ? self : this);
