'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const E = require('../lib/engine.cjs');
const { Provider } = require('../lib/provider.cjs');
const { Store, defaults } = require('../desktop/store.cjs');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const ms = (s) => Date.parse(s + '+08:00');
const bars = (prices) =>
  prices.map((p, i) => ({
    date_ms: ms(`2026-11-${String(i + 2).padStart(2, '0')}T00:00:00`),
    open_price: p,
    high_price: p + 1,
    low_price: p - 1,
    close_price: p,
    volume: 10000,
  }));
const strategy = {
  version: 1,
  buy: [{ op: 'cross_up', period: 2 }],
  sell: [{ op: 'cross_down', period: 2 }],
};
test('Shanghai date and trading sessions include lunch and weekend exclusion', () => {
  assert.equal(E.shDate(ms('2026-12-18T00:30:00')), '2026-12-18');
  assert.ok(E.session(ms('2026-12-18T09:30:00')));
  assert.ok(!E.session(ms('2026-12-18T12:00:00')));
  assert.ok(!E.session(ms('2026-12-19T10:00:00')));
});
test('fees: minimum commission and sell-only stamp duty', () => {
  assert.equal(E.fees(1000, 'buy'), 5);
  assert.equal(E.fees(1000, 'sell'), 5.5);
  assert.equal(E.fees(100000, 'sell'), 80);
});
test('DSL rejects future or executable conditions', () => {
  assert.throws(() =>
    E.validateStrategy({
      version: 1,
      buy: [{ op: 'eval', period: 2 }],
      sell: [{ op: 'cross_down', period: 2 }],
    }),
  );
  assert.throws(() => E.validateStrategy({ version: 1, buy: [], sell: [] }));
});
test('signal at close fills only at following open, not current close', () => {
  const b = bars([10, 9, 11, 12, 8, 7]);
  b[3].open_price = 11.5;
  const r = E.backtest(b, strategy, { slippage: 0 });
  assert.equal(r.fills[0].date, '2026-11-05');
  assert.equal(r.fills[0].price, 11.5);
  assert.equal(r.fills[1].date, '2026-11-07');
  assert.equal(r.fills[1].side, 'sell');
});
test('costs, final equity, trade return and drawdown reconcile by hand', () => {
  const b = bars([10, 9, 11, 12, 8, 7]);
  const r = E.backtest(b, strategy, { initial: 100000, slippage: 0 });
  const buyQty = 8300,
    buyFee = 29.88,
    sellFee = 46.48;
  assert.equal(r.fills[0].qty, buyQty);
  assert.ok(Math.abs(r.totalFees - buyFee - sellFee) < 1e-8);
  assert.ok(
    Math.abs(r.end - (100000 - 12 * buyQty - buyFee + 7 * buyQty - sellFee)) <
      1e-8,
  );
  assert.equal(r.closedTrades, 1);
  assert.equal(r.winRatePct, 0);
  assert.ok(r.maxDrawdownPct > 40);
});
test('backtest no-lookahead: altering future bars leaves all earlier fills and equity unchanged', () => {
  const a = bars([10, 9, 11, 12, 8, 7, 10, 13, 12]),
    b = structuredClone(a);
  b[7] = {
    ...b[7],
    open_price: 17,
    high_price: 20,
    low_price: 16,
    close_price: 19,
  };
  const x = E.backtest(a, strategy),
    y = E.backtest(b, strategy);
  assert.deepEqual(x.curve.slice(0, 7), y.curve.slice(0, 7));
  assert.deepEqual(
    x.fills.filter((f) => f.date < '2026-11-09'),
    y.fills.filter((f) => f.date < '2026-11-09'),
  );
});
test('last-bar signal remains unexecuted and no undefined win rate', () => {
  const r = E.backtest(bars([10, 9, 8, 12]), strategy);
  assert.equal(r.fills.length, 0);
  assert.equal(r.unexecutedSignal, 'buy');
  assert.equal(r.winRatePct, null);
});
test('one-price limit or zero volume cannot fill', () => {
  const b = bars([10, 9, 11, 12, 8, 7]);
  b[3] = {
    ...b[3],
    open_price: 12.1,
    high_price: 12.1,
    low_price: 12.1,
    close_price: 12.1,
  };
  assert.equal(E.backtest(b, strategy).fills.length, 0);
  b[3].volume = 0;
  assert.equal(E.backtest(b, strategy).fills.length, 0);
});
test('OHLC, duplicate trading day, and costs are validated', () => {
  const a = bars([10, 9, 11, 12]);
  assert.throws(() => E.backtest([...a, a[0]], strategy));
  a[0].high_price = 1;
  assert.throws(() => E.backtest(a, strategy));
  assert.throws(() =>
    E.backtest(bars([10, 9, 11, 12]), strategy, { slippage: 0.5 }),
  );
});
test('sampling uses sampled prices instead of daily high/low and reports a real missing minute', () => {
  const input = [
    {
      timestamp: ms('2026-12-18T09:30:02'),
      last_price: 10,
      volume: 1000,
      high_price: 99,
    },
    { timestamp: ms('2026-12-18T09:30:32'), last_price: 11, volume: 1300 },
    { timestamp: ms('2026-12-18T09:32:02'), last_price: 12, volume: 1500 },
  ];
  const r = E.samplesToMinutes(input);
  assert.equal(r.bars.length, 2);
  assert.equal(r.bars[0].high_price, 11);
  assert.equal(r.bars[0].volume, 300);
  assert.ok(r.bars[0].volumeIncomplete);
  assert.equal(r.gaps[0].missingMinutes, 1);
  assert.equal(r.bars[1].volume, 200);
});
test('sampling does not count lunch or overnight as missing minutes', () => {
  const r = E.samplesToMinutes([
    { timestamp: ms('2026-12-18T11:29:30'), last_price: 10, volume: 100 },
    { timestamp: ms('2026-12-18T13:00:00'), last_price: 11, volume: 120 },
  ]);
  assert.equal(r.gaps.length, 0);
  assert.equal(r.bars.length, 2);
});
test('paper transaction honors fees, lots, and T+1 without mutating input', () => {
  const a = defaults().paper,
    t = ms('2026-12-17T10:00:00'),
    quote = { last_price: 10, volume: 10000, high_price: 11, low_price: 9 };
  const b = E.executePaper(
    a,
    { thscode: '600519.SH', side: 'buy', quantity: 100 },
    quote,
    t,
    t,
  );
  assert.equal(a.cash, 100000);
  assert.ok(b.cash < 98995.01);
  assert.equal(b.positions['600519.SH'].quantity, 100);
  assert.throws(
    () =>
      E.executePaper(
        b,
        { thscode: '600519.SH', side: 'sell', quantity: 100 },
        quote,
        t,
        t,
      ),
    /T\+1/,
  );
  const t2 = ms('2026-12-18T10:00:00');
  const c = E.executePaper(
    b,
    { thscode: '600519.SH', side: 'sell', quantity: 100 },
    quote,
    t2,
    t2,
  );
  assert.equal(c.positions['600519.SH'].quantity, 0);
  assert.equal(c.orders.length, 2);
  assert.ok(c.cash < 100000);
});
test('paper rejects stale, future, zero-price, and off-session quotes', () => {
  const a = defaults().paper,
    t = ms('2026-12-18T10:00:00'),
    order = { thscode: '600519.SH', side: 'buy', quantity: 100 },
    q = { last_price: 10, volume: 10000, high_price: 11, low_price: 9 };
  assert.throws(() => E.executePaper(a, order, q, t - 121000, t), /120秒/);
  assert.throws(() => E.executePaper(a, order, q, t + 10000, t));
  assert.throws(() => E.executePaper(a, order, { ...q, last_price: 0 }, t, t));
  assert.throws(() =>
    E.executePaper(
      a,
      order,
      q,
      ms('2026-12-18T12:00:00'),
      ms('2026-12-18T12:00:00'),
    ),
  );
});
test('without a key provider makes zero network calls', async () => {
  let count = 0;
  const p = new Provider(
    () => '',
    async () => {
      count++;
    },
  );
  await assert.rejects(() => p.request('snapshot'), /密钥/);
  assert.equal(count, 0);
});
test('provider sends documented URL, header, milliseconds and data.item', async () => {
  const p = new Provider(
    () => 'OFFLINE_TEST_ONLY',
    async (url, options) => {
      assert.equal(url.origin, 'https://fuyao.aicubes.cn');
      assert.equal(url.pathname, '/api/a-share/prices/historical');
      assert.equal(url.searchParams.get('interval'), '1d');
      assert.equal(options.headers['X-api-key'], 'OFFLINE_TEST_ONLY');
      assert.equal(options.redirect, 'error');
      return {
        ok: true,
        status: 200,
        json: async () => ({ code: 0, data: { timestamp: 123, item: [] } }),
      };
    },
  );
  const r = await p.request('historical', {
    interval: '1d',
    thscode: '600519.SH',
    start: 1000,
    end: 2000,
    adjust: 'none',
  });
  assert.deepEqual(r.item, []);
  assert.equal(r.timestamp, 123);
});
test('provider checks business error even when HTTP200 and does not echo server message', async () => {
  const p = new Provider(
    () => 'OFFLINE_TEST_ONLY',
    async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        code: 2001,
        message: 'do not echo OFFLINE_TEST_ONLY',
        data: null,
      }),
    }),
  );
  await assert.rejects(
    () => p.request('snapshot'),
    (e) =>
      e.message.includes('2001') && !e.message.includes('OFFLINE_TEST_ONLY'),
  );
});
test('daily limit halts further network calls', async () => {
  let count = 0;
  const p = new Provider(
    () => 'OFFLINE_TEST_ONLY',
    async () => {
      count++;
      return {
        ok: false,
        status: 429,
        json: async () => ({ code: 4001, message: 'daily_limited' }),
      };
    },
  );
  await assert.rejects(() => p.request('snapshot'), /今日额度/);
  await assert.rejects(() => p.request('snapshot'), /已限流/);
  assert.equal(count, 1);
});
test('HTTP429 without JSON is also rate limited', async () => {
  const p = new Provider(
    () => 'OFFLINE_TEST_ONLY',
    async () => ({
      ok: false,
      status: 429,
      json: async () => {
        throw Error('html');
      },
    }),
  );
  await assert.rejects(() => p.request('snapshot'), /429/);
  assert.ok(p.blockUntil > Date.now());
});
test('data persistence is atomic with previous backup; corrupt data never overwritten', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wole-stock-unit-'));
  try {
    const s = new Store(dir);
    s.state.diary['2026-12-18'] = { premarket: '离线测试' };
    s.save();
    s.state.watchlist.push({ thscode: '600519.SH', name: '测试代码' });
    s.save();
    const r = new Store(dir);
    assert.equal(r.state.diary['2026-12-18'].premarket, '离线测试');
    assert.ok(fs.existsSync(s.file + '.bak'));
    fs.writeFileSync(s.file, '{broken');
    assert.throws(() => new Store(dir), /保护原文件/);
    assert.equal(fs.readFileSync(s.file, 'utf8'), '{broken');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
