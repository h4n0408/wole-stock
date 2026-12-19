'use strict';
const E = require('./engine.cjs');

function roundTickUp(price) {
  if (!Number.isFinite(price) || price <= 0) return null;
  return Math.ceil(price * 100 - 1e-9) / 100;
}

function classifyBoard(thscode, name = '') {
  E.code(thscode);
  const isST = /(^|\s|\*)ST/i.test(String(name || ''));
  const code = thscode.slice(0, 6);
  const market = thscode.slice(7);
  if (market === 'BJ' || /^(4|8|92)/.test(code)) {
    return {
      board: 'bj',
      boardLabel: isST ? '北交所ST' : '北交所',
      benchmark: '899050.BJ',
      fallbackBenchmark: '000001.SH',
      benchmarkName: '北证50',
      dailyLimitPct: 30,
      normalDays: 3,
      normalThresholdPct: 40,
      severeRules: [
        { id: '10d100', label: '10日100%', days: 10, thresholdPct: 100 },
        { id: '30d200', label: '30日200%', days: 30, thresholdPct: 200 },
      ],
    };
  }
  if (market === 'SH' && /^(688|689)/.test(code)) {
    return {
      board: 'star',
      boardLabel: isST ? '科创板ST' : '科创板',
      benchmark: '000688.SH',
      fallbackBenchmark: '000001.SH',
      benchmarkName: '科创50',
      dailyLimitPct: 20,
      normalDays: 3,
      normalThresholdPct: 30,
      severeRules: [
        { id: '10d100', label: '10日100%', days: 10, thresholdPct: 100 },
        { id: '30d200', label: '30日200%', days: 30, thresholdPct: 200 },
      ],
    };
  }
  if (market === 'SZ' && /^(300|301|302|303)/.test(code)) {
    return {
      board: 'chinext',
      boardLabel: isST ? '创业板ST' : '创业板',
      benchmark: '399102.SZ',
      fallbackBenchmark: '399001.SZ',
      benchmarkName: '创业板综指',
      dailyLimitPct: 20,
      normalDays: 3,
      normalThresholdPct: 30,
      severeRules: [
        { id: '10d100', label: '10日100%', days: 10, thresholdPct: 100 },
        { id: '30d200', label: '30日200%', days: 30, thresholdPct: 200 },
      ],
    };
  }
  if (market === 'SH') {
    return {
      board: 'sh_main',
      boardLabel: isST ? '沪市ST' : '沪市主板',
      benchmark: '000002.SH',
      fallbackBenchmark: '000001.SH',
      benchmarkName: '上证A指',
      dailyLimitPct: isST ? 5 : 10,
      normalDays: 3,
      normalThresholdPct: isST ? 12 : 20,
      severeRules: [
        { id: '10d100', label: '10日100%', days: 10, thresholdPct: 100 },
        { id: '30d200', label: '30日200%', days: 30, thresholdPct: 200 },
      ],
    };
  }
  return {
    board: 'sz_main',
    boardLabel: isST ? '深市ST' : '深市主板',
    benchmark: '399107.SZ',
    fallbackBenchmark: '399001.SZ',
    benchmarkName: '深证A指',
    dailyLimitPct: isST ? 5 : 10,
    normalDays: 3,
    normalThresholdPct: isST ? 12 : 20,
    severeRules: [
      { id: '10d100', label: '10日100%', days: 10, thresholdPct: 100 },
      { id: '30d200', label: '30日200%', days: 30, thresholdPct: 200 },
    ],
  };
}

function normalizeByDate(bars) {
  const map = new Map();
  for (const b of bars ?? []) {
    if (!b || !Number.isFinite(b.close_price) || b.close_price <= 0) continue;
    const d = b.date || (Number.isFinite(b.date_ms) ? E.shDate(b.date_ms) : null);
    if (!d) continue;
    map.set(d, {
      date: d,
      close: b.close_price,
      open: b.open_price ?? b.close_price,
      high: b.high_price ?? b.close_price,
      low: b.low_price ?? b.close_price,
      volume: b.volume ?? 0,
      turnover: b.turnover ?? 0,
    });
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function evalRule(aligned, { id, label, days, thresholdPct }, dailyLimitPct, nextIndexPct = 0) {
  const n = aligned.length;
  const curr = aligned[n - 1];
  const prev = aligned[n - 2];
  const T = thresholdPct / 100;
  const maxTodayK = Math.min(days, n - 1);

  let bestDev = null;
  let tightestToday = null;

  for (let k = 1; k <= maxTodayK; k++) {
    const base = aligned[n - 1 - k];
    const stockRet = curr.stockClose / base.stockClose - 1;
    const indexRet = curr.indexClose / base.indexClose - 1;
    const devPct = (stockRet - indexRet) * 100;
    const rawTriggerPrice = base.stockClose * (1 + T + indexRet);
    const triggerPrice = roundTickUp(rawTriggerPrice);
    const todayTotalGainPct = (triggerPrice / prev.stockClose - 1) * 100;
    const todaySpacePct = ((triggerPrice - curr.stockClose) / prev.stockClose) * 100;
    const remainFromCurrPct = (triggerPrice / curr.stockClose - 1) * 100;
    const item = {
      days: k,
      baseDate: base.date,
      baseStockClose: base.stockClose,
      baseIndexClose: base.indexClose,
      stockRetPct: stockRet * 100,
      indexRetPct: indexRet * 100,
      devPct,
      triggered: devPct >= thresholdPct - 1e-6,
      triggerPrice,
      todayTotalGainPct,
      todaySpacePct,
      remainFromCurrPct,
    };
    if (!bestDev || item.devPct > bestDev.devPct) bestDev = item;
    if (!tightestToday || item.triggerPrice < tightestToday.triggerPrice) tightestToday = item;
  }

  // Next trading day (t+1): window of length m in [1..days] uses base aligned[n - m] (k' = m - 1 in [0..days-1]).
  const maxNextBaseShift = Math.min(days - 1, n - 1);
  const gIdx = (Number.isFinite(nextIndexPct) ? nextIndexPct : 0) / 100;
  const assumedNextIndex = curr.indexClose * (1 + gIdx);
  let tightestNext = null;
  const nextWindows = [];

  for (let shift = 0; shift <= maxNextBaseShift; shift++) {
    const base = aligned[n - 1 - shift];
    const windowDays = shift + 1;
    const nextIndexRet = assumedNextIndex / base.indexClose - 1;
    const rawPrice = base.stockClose * (1 + T + nextIndexRet);
    const nextTriggerPrice = roundTickUp(rawPrice);
    const nextTriggerGainPct = (nextTriggerPrice / curr.stockClose - 1) * 100;
    const entry = {
      windowDays,
      baseDate: base.date,
      baseStockClose: base.stockClose,
      baseIndexClose: base.indexClose,
      nextIndexRetPct: nextIndexRet * 100,
      nextTriggerPrice,
      nextTriggerGainPct,
      withinLimit: nextTriggerGainPct <= dailyLimitPct + 0.05,
    };
    nextWindows.push(entry);
    if (!tightestNext || entry.nextTriggerPrice < tightestNext.nextTriggerPrice) tightestNext = entry;
  }

  return {
    id,
    label,
    days,
    thresholdPct,
    availableDays: maxTodayK,
    bestDev,
    tightestToday,
    tightestNext,
    nextWindows: nextWindows.slice(-Math.min(days, 10)),
  };
}

function computeDeviation({
  thscode,
  name = '',
  stockBars,
  indexBars,
  targetDate,
  benchmarkCode,
  benchmarkName,
  nextIndexPct = 0,
  meta = {},
}) {
  const info = classifyBoard(thscode, name);
  const stocks = normalizeByDate(stockBars).filter((b) => !targetDate || b.date <= targetDate);
  const indexMap = new Map(normalizeByDate(indexBars).map((b) => [b.date, b]));
  const aligned = [];
  for (const s of stocks) {
    const idx = indexMap.get(s.date);
    if (idx) aligned.push({ date: s.date, stockClose: s.close, indexClose: idx.close, turnover: s.turnover, volume: s.volume });
  }
  if (aligned.length < 2) {
    return {
      thscode,
      name: name || thscode,
      insufficient: true,
      error: '有效对齐日K不足2根，无法测算偏离值',
      board: info.board,
      boardLabel: info.boardLabel,
      dailyLimitPct: info.dailyLimitPct,
      benchmarkCode: benchmarkCode || info.benchmark,
      benchmarkName: benchmarkName || info.benchmarkName,
      meta,
    };
  }
  const curr = aligned[aligned.length - 1];
  const prev = aligned[aligned.length - 2];
  const todayPct = (curr.stockClose / prev.stockClose - 1) * 100;
  const indexTodayPct = (curr.indexClose / prev.indexClose - 1) * 100;

  const rule10 = evalRule(aligned, info.severeRules[0], info.dailyLimitPct, nextIndexPct);
  const rule30 = evalRule(aligned, info.severeRules[1], info.dailyLimitPct, nextIndexPct);
  const ruleNormal = evalRule(
    aligned,
    { id: 'normal3d', label: `${info.normalDays}日${info.normalThresholdPct}%`, days: info.normalDays, thresholdPct: info.normalThresholdPct },
    info.dailyLimitPct,
    nextIndexPct,
  );

  // Choose the most critical severe rule for summary columns
  const primaryToday =
    rule30.tightestToday.todaySpacePct < rule10.tightestToday.todaySpacePct ? rule30 : rule10;
  const primaryNext =
    rule30.tightestNext.nextTriggerGainPct < rule10.tightestNext.nextTriggerGainPct ? rule30 : rule10;
  const displayDevRule =
    rule30.bestDev.triggered || rule30.tightestToday.todaySpacePct < rule10.tightestToday.todaySpacePct
      ? rule30
      : rule10;

  // Count consecutive limit-ups approximation from recent bars if not provided in meta
  let boardTag = meta.boardTag || '';
  if (!boardTag) {
    const lim = info.dailyLimitPct - 0.15;
    let streak = 0;
    for (let i = aligned.length - 1; i >= 1; i--) {
      const p = (aligned[i].stockClose / aligned[i - 1].stockClose - 1) * 100;
      if (p >= lim) streak++;
      else break;
    }
    if (streak === 1) boardTag = '首板';
    else if (streak > 1) boardTag = `${streak}连板`;
    else if (aligned.length >= 3) {
      let prevStreak = 0;
      for (let i = aligned.length - 2; i >= 1; i--) {
        const p = (aligned[i].stockClose / aligned[i - 1].stockClose - 1) * 100;
        if (p >= lim) prevStreak++;
        else break;
      }
      if (prevStreak === 1) boardTag = '昨日首板';
      else if (prevStreak > 1) boardTag = `昨${prevStreak}连板`;
    }
  }

  return {
    thscode,
    name: name || thscode,
    tradeDate: curr.date,
    close: curr.stockClose,
    prevClose: prev.stockClose,
    todayPct,
    indexClose: curr.indexClose,
    indexTodayPct,
    board: info.board,
    boardLabel: info.boardLabel,
    dailyLimitPct: info.dailyLimitPct,
    benchmarkCode: benchmarkCode || info.benchmark,
    benchmarkName: benchmarkName || info.benchmarkName,
    alignedDays: aligned.length,
    boardTag,
    concept: meta.concept || '',
    maxDevPct: displayDevRule.bestDev.devPct,
    maxDevDays: displayDevRule.bestDev.days,
    maxDevRule: displayDevRule.label,
    todaySpacePct: primaryToday.tightestToday.todaySpacePct,
    todayTriggerGainPct: primaryToday.tightestToday.todayTotalGainPct,
    todayTriggerPrice: primaryToday.tightestToday.triggerPrice,
    todayRuleLabel: primaryToday.label,
    todayTriggered: rule10.bestDev.triggered || rule30.bestDev.triggered,
    nextTriggerGainPct: primaryNext.tightestNext.nextTriggerGainPct,
    nextTriggerPrice: primaryNext.tightestNext.nextTriggerPrice,
    nextRuleLabel: primaryNext.label,
    nextWindowDays: primaryNext.tightestNext.windowDays,
    nextBaseDate: primaryNext.tightestNext.baseDate,
    nextBaseStockClose: primaryNext.tightestNext.baseStockClose,
    nextBaseIndexClose: primaryNext.tightestNext.baseIndexClose,
    nextWithinLimit: primaryNext.tightestNext.withinLimit,
    rule10,
    rule30,
    ruleNormal,
    meta,
  };
}

module.exports = { classifyBoard, computeDeviation, roundTickUp };
