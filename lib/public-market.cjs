'use strict';
const E = require('./engine.cjs');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// Convert standard thscode (stock or standard exchange index) to Eastmoney secid.
function toSecid(thscode) {
  if (typeof thscode !== 'string' || !/^\d{6}\.(SH|SZ|BJ)$/.test(thscode)) {
    throw Error('代码格式错误，须为 6位代码.SH/SZ/BJ');
  }
  const [code, market] = thscode.split('.');
  return `${market === 'SH' ? '1' : '0'}.${code}`;
}

function toTencentCode(thscode) {
  const [code, market] = thscode.split('.');
  return market.toLowerCase() + code;
}

async function fetchJson(url, headers = {}, transport = fetch) {
  let resp;
  try {
    resp = await transport(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw Error('公开行情补充源网络连接失败或超时');
  }
  if (!resp.ok) throw Error(`公开行情补充源 HTTP ${resp.status}`);
  return resp.json();
}

function parseEastmoneyTrends(data) {
  if (!data || !Array.isArray(data.trends) || !data.trends.length) return null;
  const byDate = new Map();
  for (const row of data.trends) {
    const parts = String(row).split(',');
    if (parts.length < 7) continue;
    const [dtStr, openStr, closeStr, highStr, lowStr, volStr, amtStr, avgStr] = parts;
    const [d, hm] = dtStr.split(' ');
    if (!d || !hm) continue;
    const t = Date.parse(`${d}T${hm}:00+08:00`);
    const close = Number(closeStr);
    if (!Number.isFinite(t) || !(close > 0)) continue;
    const rawOpen = Number(openStr);
    const open = rawOpen > 0 ? rawOpen : close;
    const high = Math.max(Number(highStr) || close, open, close);
    const low = Math.min(Number(lowStr) > 0 ? Number(lowStr) : close, open, close);
    const volume = Math.max(0, Number(volStr) || 0) * 100; // lots -> shares
    const turnover = Math.max(0, Number(amtStr) || 0);
    const avg = Number(avgStr);
    const list = byDate.get(d) ?? [];
    list.push({
      date_ms: t,
      open_price: open,
      high_price: high,
      low_price: low,
      close_price: close,
      volume,
      turnover,
      avg_price: Number.isFinite(avg) && avg > 0 ? avg : null,
      previous_close: null,
    });
    byDate.set(d, list);
  }
  const dates = [...byDate.keys()].sort();
  if (!dates.length) return null;
  const latestPreClose = Number(data.preClose) > 0 ? Number(data.preClose) : null;
  const firstPrePrice = Number(data.prePrice) > 0 ? Number(data.prePrice) : null;
  const days = {};
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i];
    const bars = byDate.get(d).sort((a, b) => a.date_ms - b.date_ms);
    let prevClose;
    if (i === dates.length - 1 && latestPreClose) prevClose = latestPreClose;
    else if (i > 0) prevClose = days[dates[i - 1]].at(-1).close_price;
    else prevClose = firstPrePrice || bars[0].open_price;
    for (const b of bars) b.previous_close = prevClose;
    days[d] = bars;
  }
  return {
    name: data.name || null,
    preClose: latestPreClose,
    dates: dates.reverse(),
    days,
  };
}

function parseTencentMinute(json, tcode) {
  const entry = json?.data?.[tcode];
  const rawDate = entry?.data?.date;
  const rows = entry?.data?.data;
  if (!rawDate || !Array.isArray(rows) || !rows.length) return null;
  const d = String(rawDate).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const qt = entry?.qt?.[tcode];
  const prevClose = Number(qt?.[4]) > 0 ? Number(qt[4]) : null;
  const name = qt?.[1] || null;
  const bars = [];
  let prevCumVol = 0;
  let prevCumAmt = 0;
  for (const line of rows) {
    const parts = String(line).trim().split(/\s+/);
    if (parts.length < 3) continue;
    const hhmm = parts[0];
    if (!/^\d{4}$/.test(hhmm)) continue;
    const t = Date.parse(`${d}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00+08:00`);
    const price = Number(parts[1]);
    const cumVol = Number(parts[2]) || 0;
    const cumAmt = Number(parts[3]) || 0;
    if (!Number.isFinite(t) || !(price > 0)) continue;
    const m = E.session(t) || (hhmm === '1130' || hhmm === '1500');
    if (!m) continue;
    const deltaVol = Math.max(0, cumVol - prevCumVol) * 100;
    const deltaAmt = Math.max(0, cumAmt - prevCumAmt);
    prevCumVol = cumVol;
    prevCumAmt = cumAmt;
    bars.push({
      date_ms: t,
      open_price: price,
      high_price: price,
      low_price: price,
      close_price: price,
      volume: deltaVol,
      turnover: deltaAmt,
      previous_close: prevClose,
    });
  }
  if (!bars.length) return null;
  return {
    name,
    preClose: prevClose,
    dates: [d],
    days: { [d]: bars },
  };
}

async function fetchIntraday(thscode, { ndays = 5, transport = fetch } = {}) {
  E.code(thscode);
  const secid = toSecid(thscode);
  const emUrl = `https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=${Math.min(5, Math.max(1, ndays))}&iscr=0`;
  let emErr = '';
  try {
    const json = await fetchJson(emUrl, { Referer: 'https://quote.eastmoney.com/' }, transport);
    const parsed = parseEastmoneyTrends(json?.data);
    if (parsed) {
      return {
        thscode,
        ...parsed,
        source: '公开分时补充源 · 东方财富（最近5个交易日完整分时）',
        receivedAt: Date.now(),
      };
    }
  } catch (e) {
    emErr = e.message;
  }
  // Fallback to Tencent minute feed (latest trading day)
  const tcode = toTencentCode(thscode);
  const txUrl = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${encodeURIComponent(tcode)}`;
  try {
    const json = await fetchJson(txUrl, { Referer: 'https://gu.qq.com/' }, transport);
    const parsed = parseTencentMinute(json, tcode);
    if (parsed) {
      return {
        thscode,
        ...parsed,
        source: '公开分时补充源 · 腾讯行情（最近交易日分时）',
        receivedAt: Date.now(),
      };
    }
  } catch (e) {
    throw Error(`分时获取失败（东方财富：${emErr || '空数据'}；腾讯：${e.message}）`);
  }
  throw Error('公开分时补充源暂未返回该股分时数据');
}

async function fetchMinuteKLines(thscode, { klt = 5, limit = 240, transport = fetch } = {}) {
  E.code(thscode);
  if (![5, 15, 30, 60].includes(klt)) throw Error('分钟周期仅支持 5/15/30/60 分钟');
  const secid = toSecid(thscode);
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59&klt=${klt}&fqt=1&lmt=${limit}&end=20500101`;
  const json = await fetchJson(url, { Referer: 'https://quote.eastmoney.com/' }, transport);
  const rows = json?.data?.klines;
  if (!Array.isArray(rows) || !rows.length) return { thscode, klt, bars: [], source: `公开分钟K补充源 · 东方财富 ${klt}分钟K`, receivedAt: Date.now() };
  const bars = [];
  for (const row of rows) {
    const p = String(row).split(',');
    if (p.length < 7) continue;
    const [dtStr, openStr, closeStr, highStr, lowStr, volStr, amtStr] = p;
    const [d, hm] = dtStr.split(' ');
    const t = Date.parse(`${d}T${hm || '15:00'}:00+08:00`);
    const open = Number(openStr), close = Number(closeStr), high = Number(highStr), low = Number(lowStr);
    if (!Number.isFinite(t) || !(close > 0) || !(open > 0)) continue;
    bars.push({
      date_ms: t,
      open_price: open,
      high_price: Math.max(high, open, close),
      low_price: Math.min(low, open, close),
      close_price: close,
      volume: Math.max(0, Number(volStr) || 0) * 100,
      turnover: Math.max(0, Number(amtStr) || 0),
    });
  }
  return {
    thscode,
    klt,
    bars: bars.sort((a, b) => a.date_ms - b.date_ms),
    source: `公开分钟K补充源 · 东方财富 ${klt}分钟前复权`,
    receivedAt: Date.now(),
  };
}

async function fetchDailyKLines(thscode, { limit = 50, adjust = 'forward', transport = fetch } = {}) {
  const secid = toSecid(thscode);
  const fqt = adjust === 'none' ? 0 : adjust === 'backward' ? 2 : 1;
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59&klt=101&fqt=${fqt}&lmt=${limit}&end=20500101`;
  const json = await fetchJson(url, { Referer: 'https://quote.eastmoney.com/' }, transport);
  const rows = json?.data?.klines;
  if (!Array.isArray(rows) || !rows.length) return { thscode, name: json?.data?.name || null, item: [], source: '公开日K补充源 · 东方财富' };
  const item = [];
  for (const row of rows) {
    const p = String(row).split(',');
    if (p.length < 7) continue;
    const [d, openStr, closeStr, highStr, lowStr, volStr, amtStr] = p;
    const t = Date.parse(`${d}T00:00:00+08:00`);
    const open = Number(openStr), close = Number(closeStr), high = Number(highStr), low = Number(lowStr);
    if (!Number.isFinite(t) || !(close > 0)) continue;
    item.push({
      date: d,
      date_ms: t,
      open_price: open > 0 ? open : close,
      high_price: Math.max(high > 0 ? high : close, close),
      low_price: Math.min(low > 0 ? low : close, close),
      close_price: close,
      volume: Math.max(0, Number(volStr) || 0) * 100,
      turnover: Math.max(0, Number(amtStr) || 0),
    });
  }
  return {
    thscode,
    name: json?.data?.name || null,
    item: item.sort((a, b) => a.date_ms - b.date_ms),
    source: '公开日K补充源 · 东方财富',
    receivedAt: Date.now(),
  };
}

function normalizeSeats(rows, side) {
  const out = [];
  for (const r of rows ?? []) {
    const buy = Number(r.BUY) || 0;
    const sell = Number(r.SELL) || 0;
    const net = Number.isFinite(Number(r.NET)) ? Number(r.NET) : buy - sell;
    out.push({
      deptCode: r.OPERATEDEPT_CODE || '',
      deptName: r.OPERATEDEPT_NAME || '未知营业部',
      buy,
      sell,
      net,
      buyRatio: Number.isFinite(Number(r.TOTAL_BUYRIO)) ? Number(r.TOTAL_BUYRIO) : null,
      sellRatio: Number.isFinite(Number(r.TOTAL_SELLRIO)) ? Number(r.TOTAL_SELLRIO) : null,
      explanation: r.EXPLANATION || '',
      closePrice: Number.isFinite(Number(r.CLOSE_PRICE)) ? Number(r.CLOSE_PRICE) : null,
      changeRate: Number.isFinite(Number(r.CHANGE_RATE)) ? Number(r.CHANGE_RATE) : null,
      accumAmount: Number.isFinite(Number(r.ACCUM_AMOUNT)) ? Number(r.ACCUM_AMOUNT) : null,
      accumVolume: Number.isFinite(Number(r.ACCUM_VOLUME)) ? Number(r.ACCUM_VOLUME) : null,
      side,
    });
  }
  return out;
}

async function fetchDragonSeats(thscode, date, { transport = fetch } = {}) {
  E.code(thscode);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('日期无效');
  const code = thscode.slice(0, 6);
  const filter = encodeURIComponent(`(SECURITY_CODE="${code}")(TRADE_DATE='${date}')`);
  const base = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
  const buyUrl = `${base}?reportName=RPT_BILLBOARD_DAILYDETAILSBUY&columns=ALL&filter=${filter}&pageSize=30`;
  const sellUrl = `${base}?reportName=RPT_BILLBOARD_DAILYDETAILSSELL&columns=ALL&filter=${filter}&pageSize=30`;
  const [buyJson, sellJson] = await Promise.all([
    fetchJson(buyUrl, { Referer: 'https://data.eastmoney.com/' }, transport),
    fetchJson(sellUrl, { Referer: 'https://data.eastmoney.com/' }, transport),
  ]);
  const buyAll = normalizeSeats(buyJson?.result?.data, 'buy');
  const sellAll = normalizeSeats(sellJson?.result?.data, 'sell');

  const groupMap = new Map();
  const ensure = (exp, row) => {
    const key = exp || '龙虎榜上榜';
    let g = groupMap.get(key);
    if (!g) {
      g = {
        explanation: key,
        rangeDays: /连续三个交易日|三个交易日|3日/.test(key) ? 3 : 1,
        closePrice: row.closePrice,
        changeRate: row.changeRate,
        accumAmount: row.accumAmount,
        buySeats: [],
        sellSeats: [],
      };
      groupMap.set(key, g);
    }
    if (g.closePrice == null && row.closePrice != null) g.closePrice = row.closePrice;
    if (g.changeRate == null && row.changeRate != null) g.changeRate = row.changeRate;
    if (g.accumAmount == null && row.accumAmount != null) g.accumAmount = row.accumAmount;
    return g;
  };

  for (const r of buyAll) ensure(r.explanation, r).buySeats.push(r);
  for (const r of sellAll) ensure(r.explanation, r).sellSeats.push(r);

  const boards = [...groupMap.values()].map((g) => {
    const buySeats = g.buySeats.sort((a, b) => b.buy - a.buy).slice(0, 5);
    const sellSeats = g.sellSeats.sort((a, b) => b.sell - a.sell).slice(0, 5);
    // Deduplicate seats that appear in both buy top-5 and sell top-5 with identical dept+buy+sell
    const seen = new Map();
    const union = [];
    for (const s of [...buySeats, ...sellSeats]) {
      const k = `${s.deptCode || s.deptName}|${s.buy}|${s.sell}`;
      const used = seen.get(k) || 0;
      const inBuyCount = buySeats.filter((x) => `${x.deptCode || x.deptName}|${x.buy}|${x.sell}` === k).length;
      const inSellCount = sellSeats.filter((x) => `${x.deptCode || x.deptName}|${x.buy}|${x.sell}` === k).length;
      const maxKeep = Math.max(inBuyCount, inSellCount);
      if (used < maxKeep) {
        seen.set(k, used + 1);
        union.push(s);
      }
    }
    const totalBuy = union.reduce((s, x) => s + x.buy, 0);
    const totalSell = union.reduce((s, x) => s + x.sell, 0);
    return {
      ...g,
      buySeats,
      sellSeats,
      totalBuy,
      totalSell,
      totalNet: totalBuy - totalSell,
    };
  });

  return {
    thscode,
    date,
    boards,
    source: '公开龙虎榜席位明细 · 东方财富数据中心',
    receivedAt: Date.now(),
  };
}

module.exports = {
  toSecid,
  parseEastmoneyTrends,
  parseTencentMinute,
  fetchIntraday,
  fetchMinuteKLines,
  fetchDailyKLines,
  fetchDragonSeats,
};
