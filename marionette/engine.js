/* Paper-trading engine. Knows nothing about the page or where quotes come from. */
(function (root) {
  const MIN = 60e3, FEE = 0.003;
  const ratio = (b, s) => b / Math.max(1, s);

  // Each finger is one specialised module. `want` returns a score; 0 means "not my kind of trade".
  const FINGERS = [
    { id: 'L1', name: 'Momentum', about: 'Buys coins already climbing over the last 5 minutes', tp: 25, sl: 8, hold: 45,
      want: p => p.chg5 > 3 && p.buys5 > p.sells5 ? p.chg5 : 0 },
    { id: 'L2', name: 'Dip buyer', about: 'Buys a sharp 5 minute drop inside a rising hour', tp: 15, sl: 8, hold: 40,
      want: p => p.chg5 < -3 && p.chg1 > 4 ? -p.chg5 : 0 },
    { id: 'L3', name: 'Fresh pools', about: 'Buys pools less than 6 hours old that hold their price', tp: 40, sl: 12, hold: 30,
      want: (p, t) => t - p.created < 360 * MIN && p.chg5 > 0 ? 1 + p.chg5 : 0 },
    { id: 'L4', name: 'Volume surge', about: 'Buys when 5 minute volume runs well above the hourly pace', tp: 25, sl: 8, hold: 40,
      want: p => p.vol5 * 12 > p.vol1 * 1.4 && p.chg5 > 0 ? p.vol5 * 12 / Math.max(1, p.vol1) : 0 },
    { id: 'L5', name: 'Deep liquidity', about: 'Buys only the deepest pools, on small rises', tp: 10, sl: 5, hold: 90,
      want: p => p.liq > 150e3 && p.chg5 > 0.5 ? p.liq / 1e5 : 0 },
    { id: 'R1', name: 'Breakout', about: 'Buys a new 30 minute high', tp: 30, sl: 8, hold: 60,
      want: (p, t) => {
        const h = p.hist.filter(x => x[0] > t - 30 * MIN && x[0] < t);
        return h.length > 30 && p.price > Math.max(...h.map(x => x[1])) * 1.001 ? 1 + Math.max(0, p.chg5) : 0;
      } },
    { id: 'R2', name: 'Rebound', about: 'Buys the first upturn after a bad hour', tp: 18, sl: 9, hold: 60,
      want: p => p.chg1 < -8 && p.chg5 > 1 ? -p.chg1 : 0 },
    { id: 'R3', name: 'Buy pressure', about: 'Buys when buyers outnumber sellers by half again', tp: 20, sl: 8, hold: 30,
      want: p => p.buys5 > 15 && ratio(p.buys5, p.sells5) > 1.5 ? ratio(p.buys5, p.sells5) : 0 },
    { id: 'R4', name: 'Small caps', about: 'Buys rising coins valued under $1M', tp: 50, sl: 15, hold: 60,
      want: p => p.mcap > 0 && p.mcap < 1e6 && p.chg5 > 1.5 ? p.chg5 : 0 },
    { id: 'R5', name: 'Steady trend', about: 'Buys a strong hour that is not overheating now', tp: 20, sl: 8, hold: 120,
      want: p => p.chg1 > 6 && p.chg5 > 0 && p.chg5 < 2 ? p.chg1 : 0 },
  ];

  const defaults = () => ({
    start: 100, size: 90, minLiq: 25000, minVol: 5000, maxAge: 0,
    f: FINGERS.map(({ tp, sl, hold }) => ({ on: true, tp, sl, hold })),
  });

  class Engine {
    constructor(cfg, saved) {
      this.cfg = cfg || defaults();
      this.pools = new Map();
      this.s = saved || this.blank();
    }
    blank() {
      return { start: this.cfg.start * 10, trades: [], orders: [], equity: [], checks: 0, volume: 0, n: 0,
        cool: {}, fingers: FINGERS.map(() => ({ cash: this.cfg.start, pos: null, last: null, looking: null })) };
    }
    // Why a pool may not be bought, or null when it passes.
    screen(p) {
      if (!(p.price > 0)) return 'no price';
      if (p.liq < this.cfg.minLiq) return 'low liquidity';
      if (p.vol1 < this.cfg.minVol) return 'thin volume';
      if (p.buys1 > 10 && p.sells1 === 0) return 'no sells';
      if (p.chg5 < -30) return 'crashing';
      return null;
    }
    slip(usd, p) { return Math.min(1, usd / Math.max(1, p.liq / 2)); }
    // What the position would pay out if sold now, after fee and price impact.
    value(pos) {
      const p = this.pools.get(pos.id), px = p ? p.price : pos.px;
      const gross = pos.qty * px;
      return gross * (1 - FEE) * (1 - (p ? this.slip(gross, p) : 0));
    }
    equityOf(f) { return f.cash + (f.pos ? this.value(f.pos) : 0); }
    total() { return this.s.fingers.reduce((a, f) => a + this.equityOf(f), 0); }
    log(o) { this.s.orders.unshift(o); if (this.s.orders.length > 400) this.s.orders.pop(); }

    buy(i, p, t) {
      const f = this.s.fingers[i], spend = f.cash * this.cfg.size / 100;
      if (spend < 1) return false;
      const slip = this.slip(spend, p);
      if (slip > 0.02) return false;
      const fill = p.price * (1 + slip);
      f.cash -= spend;
      f.pos = { id: p.id, sym: p.sym, t, px: p.price, entry: fill, qty: spend * (1 - FEE) / fill, spend, mcap: p.mcap };
      this.s.volume += spend;
      this.log({ t, side: 'Buy', sym: p.sym, id: p.id, i, amount: spend });
      return true;
    }
    sell(i, t, why, forced) {
      const f = this.s.fingers[i], pos = f.pos, p = this.pools.get(pos.id);
      const out = forced === undefined ? this.value(pos) : forced, pnl = out - pos.spend;
      f.cash += out; f.pos = null;
      const tr = { i, id: pos.id, sym: pos.sym, tIn: pos.t, tOut: t, entry: pos.entry, exit: p ? p.price : pos.px,
        spend: pos.spend, pnl, pct: pnl / pos.spend * 100, why };
      f.last = { t, pnl };
      this.s.trades.unshift(tr); this.s.n++;
      this.s.volume += out;
      this.s.cool[pos.id] = t + 20 * MIN;
      this.log({ t, side: 'Sell', sym: pos.sym, id: pos.id, i, amount: out, pnl, note: why });
      return tr;
    }

    // Feed in the latest quotes (array of pools) at time t, then let every finger act.
    update(quotes, t) {
      for (const q of quotes) this.pools.set(q.id, q);
      const s = this.s;
      s.fingers.forEach((f, i) => {
        if (!f.pos) return;
        const p = this.pools.get(f.pos.id), r = this.cfg.f[i];
        if (!p || t - p.at > MIN) { // never trade on a stale price
          if (t - (f.pos.seen || f.pos.t) > 60 * MIN) this.sell(i, t, 'pool vanished', 0);
          return;
        }
        f.pos.seen = t; f.pos.px = p.price;
        const pct = (this.value(f.pos) / f.pos.spend - 1) * 100;
        if (pct >= r.tp) this.sell(i, t, 'take profit');
        else if (pct <= -r.sl) this.sell(i, t, 'stop loss');
        else if (t - f.pos.t > r.hold * MIN) this.sell(i, t, 'time limit');
      });

      const held = new Set(s.fingers.filter(f => f.pos).map(f => f.pos.id));
      const fresh = [...this.pools.values()].filter(p => t - p.at < 30e3);
      const verdict = new Map(fresh.map(p => [p.id, this.screen(p)]));
      s.fingers.forEach((f, i) => {
        if (f.pos || !this.cfg.f[i].on || (f.last && t - f.last.t < 2 * MIN)) { f.looking = null; return; }
        let best = null, top = 0;
        for (const p of fresh) {
          if (held.has(p.id) || s.cool[p.id] > t) continue;
          s.checks++;
          const score = FINGERS[i].want(p, t);
          if (!(score > top)) continue;
          const why = verdict.get(p.id);
          if (why) {
            s.cool[p.id] = t + 10 * MIN;
            this.log({ t, side: 'Skip', sym: p.sym, id: p.id, i, note: why });
          } else { best = p; top = score; }
        }
        f.looking = best ? best.id : (fresh.length ? fresh[(Math.floor(t / 5000) + i * 3) % fresh.length].id : null);
        if (best && this.buy(i, best, t)) held.add(best.id);
      });
      for (const k in s.cool) if (s.cool[k] < t) delete s.cool[k];
      for (const [k, p] of this.pools) if (t - p.at > 90 * MIN && !held.has(k)) this.pools.delete(k);
      const e = s.equity, gap = e.length > 600 ? 60e3 : 15e3;
      if (!e.length || t - e[e.length - 1][0] >= gap) e.push([t, this.total()]);
      if (e.length > 1500) s.equity = e.filter((_, k) => k % 2 === 0 || k === e.length - 1);
    }
    stats() {
      const tr = this.s.trades, won = tr.filter(x => x.pnl > 0).length;
      return { total: this.total(), start: this.s.start, n: tr.length, won,
        rate: tr.length ? won / tr.length * 100 : null,
        holding: this.s.fingers.filter(f => f.pos).length,
        best: tr.length ? Math.max(...tr.map(x => x.pnl)) : null,
        avgHold: tr.length ? tr.reduce((a, x) => a + x.tOut - x.tIn, 0) / tr.length / MIN : null };
    }
  }

  // Bucket [time, price, volume] ticks into [time, open, high, low, close, volume].
  function candles(hist, ms, n) {
    const out = [];
    for (let k = hist.length - 1; k >= 0; k--) {
      const [t, p, v = 0] = hist[k], b = Math.floor(t / ms) * ms, c = out[out.length - 1];
      if (c && c[0] === b) { c[1] = p; c[2] = Math.max(c[2], p); c[3] = Math.min(c[3], p); c[5] += v; }
      else { if (out.length === n) break; out.push([b, p, p, p, p, v]); }
    }
    out.reverse();
    for (let k = 1; k < out.length; k++) { // open where the last one closed
      const c = out[k]; c[1] = out[k - 1][4]; c[2] = Math.max(c[2], c[1]); c[3] = Math.min(c[3], c[1]);
    }
    return out;
  }

  const api = { Engine, FINGERS, defaults, candles, FEE };
  if (typeof module !== 'undefined') module.exports = api; else root.Bot = api;
})(typeof self !== 'undefined' ? self : this);
