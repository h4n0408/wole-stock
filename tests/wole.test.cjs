'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Deviation = require('../lib/deviation.cjs');
const PublicMarket = require('../lib/public-market.cjs');
const { Provider, routes } = require('../lib/provider.cjs');
const createReviewActions = require('../desktop/review-actions.cjs');
const { defaults } = require('../desktop/store.cjs');

test('deviation: board classification covers main/ST/chinext/star/bj', () => {
  assert.equal(Deviation.classifyBoard('600519.SH', '贵州茅台').benchmark, '000002.SH');
  assert.equal(Deviation.classifyBoard('000721.SZ', '西安饮食').benchmark, '399107.SZ');
  assert.equal(Deviation.classifyBoard('300750.SZ', '宁德时代').dailyLimitPct, 20);
  assert.equal(Deviation.classifyBoard('688981.SH', '中芯国际').benchmark, '000688.SH');
  assert.equal(Deviation.classifyBoard('920002.BJ', '北交标的').dailyLimitPct, 30);
  const st = Deviation.classifyBoard('000001.SZ', '*ST示例');
  assert.equal(st.dailyLimitPct, 5);
  assert.equal(st.normalThresholdPct, 12);
});

test('deviation: exact 10d100% today space and next-day trigger calculation', () => {
  // Real verified data points for 000721.SZ (西安饮食) & 399107.SZ around 2026-12-18
  const dates = [
    '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10',
    '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18',
  ];
  const stockCloses = [5.67, 6.24, 6.86, 7.55, 8.31, 9.14, 10.05, 9.97, 8.97, 9.48, 10.43];
  const indexCloses = [2113.38, 2091.38, 2139.50, 2118.21, 2142.80, 2132.00, 2145.60, 2145.10, 2142.00, 2144.99, 2129.23];
  const stockBars = dates.map((d, i) => ({ date: d, close_price: stockCloses[i] }));
  const indexBars = dates.map((d, i) => ({ date: d, close_price: indexCloses[i] }));

  const res = Deviation.computeDeviation({
    thscode: '000721.SZ',
    name: '西安饮食',
    stockBars,
    indexBars,
    targetDate: '2026-12-18',
    benchmarkCode: '399107.SZ',
    benchmarkName: '深证A指',
  });
  assert.equal(res.maxDevDays, 10);
  assert.ok(Math.abs(res.maxDevPct - 83.20) < 0.05, `got ${res.maxDevPct}`);
  assert.equal(res.todayTriggerPrice, 11.39);
  assert.ok(Math.abs(res.todaySpacePct - 10.13) < 0.05, `got ${res.todaySpacePct}`);
  // Next day drops 12-04 base (5.67), tightest is 12-07 (6.24) => next trigger gain > 20% (safe for main board 10% limit)
  assert.equal(res.nextWithinLimit, false);
  assert.ok(res.nextTriggerGainPct > 19 && res.nextTriggerGainPct < 22, `got ${res.nextTriggerGainPct}`);

  // When 9-day window is the peak (like 002467), next day stays inside 10-day window and triggers within 10% limit
  const stock2Closes = [4.26, 4.19, 4.61, 5.07, 5.58, 5.26, 5.79, 6.15, 6.77, 7.45, 7.73];
  const res2 = Deviation.computeDeviation({
    thscode: '002467.SZ',
    name: '二六三',
    stockBars: dates.map((d, i) => ({ date: d, close_price: stock2Closes[i] })),
    indexBars,
    targetDate: '2026-12-18',
    benchmarkCode: '399107.SZ',
    benchmarkName: '深证A指',
  });
  assert.equal(res2.maxDevDays, 9);
  assert.ok(Math.abs(res2.maxDevPct - 82.68) < 0.05, `got ${res2.maxDevPct}`);
  assert.equal(res2.todayTriggerPrice, 8.46);
  assert.ok(Math.abs(res2.todaySpacePct - 9.80) < 0.05, `got ${res2.todaySpacePct}`);
  assert.equal(res2.nextWithinLimit, true);
  assert.ok(Math.abs(res2.nextTriggerGainPct - 9.44) < 0.08, `got ${res2.nextTriggerGainPct}`);
});

test('public-market: Eastmoney trends2 parser handles 0-open, multi-day prevClose, lots->shares', () => {
  const parsed = PublicMarket.parseEastmoneyTrends({
    name: '测试股',
    preClose: 10.5,
    prePrice: 10.0,
    trends: [
      '2026-12-17 09:30,0.00,10.20,10.20,10.20,50,51000,10.20',
      '2026-12-17 15:00,10.45,10.50,10.52,10.44,80,84000,10.35',
      '2026-12-18 09:30,10.60,10.65,10.70,10.58,100,106500,10.62',
    ],
  });
  assert.deepEqual(parsed.dates, ['2026-12-18', '2026-12-17']);
  assert.equal(parsed.days['2026-12-17'][0].open_price, 10.2);
  assert.equal(parsed.days['2026-12-17'][0].volume, 5000);
  assert.equal(parsed.days['2026-12-17'][0].previous_close, 10.0);
  assert.equal(parsed.days['2026-12-18'][0].previous_close, 10.5);
  assert.equal(parsed.days['2026-12-18'][0].avg_price, 10.62);
});

test('public-market: fetchDragonSeats deduplicates buy/sell overlap for exact totals', async () => {
  const buyRows = [
    { OPERATEDEPT_CODE: 'A', OPERATEDEPT_NAME: '国信浙江', BUY: 110439127, SELL: 100116519, NET: 10322608, EXPLANATION: '日换手率达到20%的前5只证券', CLOSE_PRICE: 6.2, CHANGE_RATE: -8.284, ACCUM_AMOUNT: 4142586992 },
    { OPERATEDEPT_CODE: 'B', OPERATEDEPT_NAME: '平安香蜜湖', BUY: 58688155, SELL: 56823479, NET: 1864676, EXPLANATION: '日换手率达到20%的前5只证券', CLOSE_PRICE: 6.2, CHANGE_RATE: -8.284, ACCUM_AMOUNT: 4142586992 },
  ];
  const sellRows = [
    buyRows[0],
    { OPERATEDEPT_CODE: 'C', OPERATEDEPT_NAME: '中信深圳', BUY: 38006919, SELL: 43084126, NET: -5077207, EXPLANATION: '日换手率达到20%的前5只证券', CLOSE_PRICE: 6.2, CHANGE_RATE: -8.284, ACCUM_AMOUNT: 4142586992 },
  ];
  const res = await PublicMarket.fetchDragonSeats('002086.SZ', '2026-12-18', {
    transport: async (url) => ({
      ok: true,
      status: 200,
      json: async () => ({
        result: { data: String(url).includes('DAILYDETAILSBUY') ? buyRows : sellRows },
      }),
    }),
  });
  assert.equal(res.boards.length, 1);
  const b = res.boards[0];
  assert.equal(b.buySeats.length, 2);
  assert.equal(b.sellSeats.length, 2);
  // Union of A, B, C (A counted once)
  assert.equal(b.totalBuy, 110439127 + 58688155 + 38006919);
  assert.equal(b.totalSell, 100116519 + 56823479 + 43084126);
  assert.equal(b.totalNet, b.totalBuy - b.totalSell);
});

test('provider: new public documented endpoints registered, AI-client-only endpoints excluded', async () => {
  assert.equal(routes.historicalBatch, '/api/a-share/prices/historical-batch');
  assert.equal(routes.dragonInstitution, '/api/a-share/special-data/dragon-tiger-stock-institution');
  assert.equal(routes.dragonDeptClassic, '/api/a-share/special-data/dragon-tiger-department-classic-record');
  assert.equal(routes.dragonDeptHistory, '/api/a-share/special-data/dragon-tiger-department-history');
  assert.ok(!Object.values(routes).some((v) => /high-frequency|capital-flow|events\/search|turnover-prediction/.test(v)));

  const p = new Provider(
    () => 'TEST_ONLY',
    async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        code: 0,
        data: { department_id: 'Q1', department_name: '测试营业部', classic_record: { thscode: '600519.SH', name: '甲', board_pattern: '5天3板' } },
      }),
    }),
  );
  const d = await p.request('dragonDeptClassic', { department_id: 'Q1' });
  assert.equal(d.department_name, '测试营业部');
});

test('review-actions: minuteData public supplement + disabled explanation + dragonSeats fallback', async () => {
  const store = { state: defaults() };
  const mockPublic = {
    fetchIntraday: async () => ({
      thscode: '002086.SZ',
      name: '东方海洋',
      dates: ['2026-12-18'],
      days: {
        '2026-12-18': [
          { date_ms: Date.parse('2026-12-18T09:30:00+08:00'), open_price: 6.6, high_price: 6.6, low_price: 6.6, close_price: 6.6, volume: 10000, turnover: 66000, previous_close: 6.76, avg_price: 6.6 },
        ],
      },
      source: '公开分时补充源 · 测试',
    }),
    fetchMinuteKLines: async () => ({ thscode: '002086.SZ', klt: 5, bars: [], source: 'test' }),
    fetchDailyKLines: async () => ({ thscode: '002086.SZ', item: [], source: 'test' }),
    fetchDragonSeats: async () => ({ thscode: '002086.SZ', date: '2026-12-18', boards: [], source: 'test' }),
  };
  const mockProvider = {
    getKey: () => 'TEST_ONLY',
    blockUntil: 0,
    usage: { requests: 0, budget: 500 },
    request: async (k) => {
      if (k === 'dragonInstitution') {
        return {
          item: [
            {
              range_days: 1,
              org_buy_value: 10000000,
              org_sell_value: 5000000,
              org_net_value: 5000000,
              org_buy_num: 1,
              org_sell_num: 1,
              buy_departments: [{ department_id: 'THS59', name: '机构专用' }],
              sell_departments: [{ department_id: 'T1', name: '测试卖方营业部' }],
            },
          ],
        };
      }
      return { item: [] };
    },
  };
  const actions = createReviewActions({
    store,
    provider: mockProvider,
    save: () => {},
    notify: () => {},
    dialog: {},
    win: () => null,
    publicMarket: mockPublic,
  });

  // With publicSupplement enabled + fetchRemote: returns full public intraday
  const m1 = await actions.minuteData({ thscode: '002086.SZ', fetchRemote: true });
  assert.equal(m1.isPublic, true);
  assert.equal(m1.bars.length, 1);

  // With publicSupplement disabled: returns empty + clear reason
  store.state.settings.publicSupplement = false;
  const m2 = await actions.minuteData({ thscode: '600519.SH', fetchRemote: true });
  assert.equal(m2.bars.length, 0);
  assert.match(m2.reasonIfEmpty, /公开行情补充源/);

  // dragonSeats gracefully falls back to Tonghuashun institution departments when public supplement is disabled
  const seats = await actions.dragonSeats({ thscode: '002086.SZ', date: '2026-12-18' });
  assert.equal(seats.boards.length, 1);
  assert.equal(seats.boards[0].buySeats[0].deptName, '机构专用');
  assert.equal(seats.boards[0].hasSeatAmounts, false);
});
