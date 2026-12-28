const test = require('node:test'), assert = require('node:assert');
const { Engine, defaults, candles } = require('../engine.js'), { SimFeed, LiveFeed } = require('../feeds.js');
const T = 1.8e12;
const pool = o => ({ id: 'a', sym: 'A', price: 1, mcap: 5e6, liq: 1e5, vol5: 1000, vol1: 12000, buys5: 5, sells5: 4, buys1: 50, sells1: 50,
  chg5: 5, chg1: 0, created: T - 9e9, at: T, hist: [], ...o });

test('money is conserved: equity equals deposits plus closed and open P&L', () => {
  for (const seed of [1, 2, 3]) {
    const sim = new SimFeed(seed, T), e = new Engine(defaults());
    for (let k = 0; k < 2500; k++) e.update(sim.step(e.s.fingers.filter(f => f.pos).map(f => f.pos.id)), sim.t);
    const closed = e.s.trades.reduce((a, x) => a + x.pnl, 0);
    const open = e.s.fingers.reduce((a, f) => a + (f.pos ? e.value(f.pos) - f.pos.spend : 0), 0);
    assert.ok(e.s.trades.length > 20);
    assert.ok(Math.abs(e.total() - (1000 + closed + open)) < 1e-6);
    const ids = e.s.fingers.filter(f => f.pos).map(f => f.pos.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});
test('a round trip at an unchanged price loses the costs', () => {
  const e = new Engine(defaults()); e.update([pool()], T);
  const i = e.s.fingers.findIndex(f => f.pos); assert.ok(i >= 0);
  assert.ok(e.sell(i, T, 'x').pnl < 0);
});
test('stop loss, take profit and time limit fire', () => {
  for (const [price, dt, why] of [[0.8, 5e3, 'stop loss'], [2, 5e3, 'take profit'], [1.01, 46 * 60e3, 'time limit']]) {
    const e = new Engine(defaults()); e.update([pool()], T);
    e.update([pool({ price, at: T + dt })], T + dt);
    assert.equal(e.s.trades[0].why, why);
  }
});
test('unsafe pools are skipped, stale prices never traded', () => {
  for (const [o, why] of [[{ liq: 100 }, 'low liquidity'], [{ sells1: 0 }, 'no sells'], [{ vol1: 10 }, 'thin volume']]) {
    const e = new Engine(defaults()); e.update([pool(o)], T);
    assert.ok(e.s.fingers.every(f => !f.pos)); assert.equal(e.s.orders[0].note, why);
  }
  const e = new Engine(defaults()); e.update([pool()], T); e.update([], T + 50 * 60e3);
  assert.equal(e.s.trades.length, 0);
});
test('candles bucket ticks', () => {
  assert.deepEqual(candles([[0, 1, 1], [30, 3, 1], [70, 2, 1]], 60, 9), [[0, 1, 3, 1, 3, 2], [60, 3, 3, 2, 2, 1]]);
});
test('live feed reads the documented response shapes and falls back when discovery fails', async () => {
  const pair = { pairAddress: 'P', baseToken: { address: 'M', symbol: 'CAT', name: 'Cat' }, priceUsd: '0.5', liquidity: { usd: 9 }, volume: { m5: 1, h1: 2 },
    txns: { m5: { buys: 1, sells: 2 }, h1: { buys: 3, sells: 4 } }, priceChange: { h1: -2 }, marketCap: 7, pairCreatedAt: 5 };
  const f = new LiveFeed(async u => u.includes('gecko') ? { ok: false, status: 429 } : { ok: true, json: async () =>
    u.includes('boosts') ? [{ chainId: 'solana', tokenAddress: 'M' }] : u.includes('/tokens/') ? [pair] : { pairs: [pair] } });
  const [p] = await f.poll([]);
  assert.equal(p.sym, 'CAT'); assert.equal(p.price, 0.5); assert.equal(p.chg5, 0); assert.equal(p.chg1, -2); assert.equal(p.sells1, 4);
});
