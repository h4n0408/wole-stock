'use strict';
const E = require('../lib/engine.cjs');
const R = require('../lib/review.cjs');
const Deviation = require('../lib/deviation.cjs');
const defaultPublicMarket = require('../lib/public-market.cjs');

const BENCHMARK_NAMES = {
  '000001.SH': '上证综指',
  '000002.SH': '上证A指',
  '000688.SH': '科创50',
  '399001.SZ': '深证成指',
  '399107.SZ': '深证A指',
  '399102.SZ': '创业板综指',
  '899050.BJ': '北证50',
};

function normalizeStockInput(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (/^\d{6}\.(SH|SZ|BJ)$/.test(s)) return s;
  if (/^\d{6}$/.test(s)) {
    if (/^(6|5|900)/.test(s)) return s + '.SH';
    if (/^(4|8|92)/.test(s)) return s + '.BJ';
    return s + '.SZ';
  }
  return '';
}

module.exports = function createActions({
  store,
  provider,
  save,
  notify,
  dialog,
  win,
  publicMarket = defaultPublicMarket,
}) {
  const state = () => store.state;
  const review = () =>
    (state().review3 ??= {
      dragonDays: {},
      dragonSeats: {},
      memberships: [],
      news: {},
      imports: {},
      deviations: {},
      seen: [],
      reminders: false,
    });
  const publicEnabled = () => state().settings?.publicSupplement !== false;
  const hasFinancialKey = () => typeof provider.getKey === 'function' && !!provider.getKey();
  const intradayCache = new Map();
  const minKlineCache = new Map();
  const benchCache = new Map();

  async function collect(kind, params, max = 30) {
    let item = [],
      next = true,
      last = null,
      pages = 0;
    while (next && pages < max) {
      const d = await provider.request(kind, { ...params, page: ++pages });
      item.push(...d.item);
      last = d;
      next = d.pagination?.has_next === true;
    }
    return { ...last, item, complete: !next, pages };
  }

  async function fetchBenchBars(codes, targetDate, errors) {
    const unique = [...new Set(codes)];
    const result = new Map();
    const missing = [];
    const now = Date.now();
    for (const c of unique) {
      const cached = benchCache.get(`${c}:${targetDate}`);
      if (cached && now - cached.fetchedAt < 300000) result.set(c, cached);
      else missing.push(c);
    }
    if (!missing.length) return result;

    const endMs = Date.parse(targetDate + 'T23:59:59+08:00');
    const startMs = endMs - 80 * 86400000;
    const stillMissing = [];

    if (hasFinancialKey()) {
      for (let i = 0; i < missing.length; i += 10) {
        const batch = missing.slice(i, i + 10);
        try {
          const d = await provider.request('indexHistoryBatch', {
            thscodes: batch.join(','),
            interval: '1d',
            start: startMs,
            end: endMs,
          });
          for (const c of batch) {
            const found = d.item.find((v) => v.thscode === c);
            if (found && Array.isArray(found.item) && found.item.length >= 2) {
              const entry = {
                code: c,
                name: BENCHMARK_NAMES[c] || c,
                bars: found.item,
                source: '同花顺 Financial-API',
                fetchedAt: Date.now(),
              };
              benchCache.set(`${c}:${targetDate}`, entry);
              result.set(c, entry);
            } else {
              stillMissing.push(c);
            }
          }
        } catch (e) {
          stillMissing.push(...batch);
          errors.push('基准指数批量查询：' + e.message);
        }
      }
    } else {
      stillMissing.push(...missing);
    }

    if (stillMissing.length && publicEnabled()) {
      await Promise.all(
        stillMissing.map(async (c) => {
          try {
            const d = await publicMarket.fetchDailyKLines(c, { limit: 65, adjust: 'none' });
            if (d.item.length >= 2) {
              const entry = {
                code: c,
                name: BENCHMARK_NAMES[c] || d.name || c,
                bars: d.item,
                source: d.source,
                fetchedAt: Date.now(),
              };
              benchCache.set(`${c}:${targetDate}`, entry);
              result.set(c, entry);
            }
          } catch (e) {
            errors.push(`基准指数 ${c}：${e.message}`);
          }
        }),
      );
    }
    return result;
  }

  async function fetchStockDailyBatch(codes, targetDate, errors) {
    const map = new Map();
    const endMs = Date.parse(targetDate + 'T23:59:59+08:00');
    const startMs = endMs - 80 * 86400000;
    const stillMissing = [];

    if (hasFinancialKey()) {
      for (let i = 0; i < codes.length; i += 10) {
        const batch = codes.slice(i, i + 10);
        try {
          const d = await provider.request('historicalBatch', {
            thscodes: batch.join(','),
            interval: '1d',
            start: startMs,
            end: endMs,
            adjust: 'forward',
          });
          for (const c of batch) {
            const found = d.item.find((v) => v.thscode === c);
            if (found && Array.isArray(found.item) && found.item.length >= 2) {
              map.set(c, { bars: found.item, name: null, source: '同花顺 Financial-API（前复权日K）' });
            } else {
              stillMissing.push(c);
            }
          }
        } catch (e) {
          stillMissing.push(...batch);
          errors.push(`日K批次 ${i / 10 + 1}：${e.message}`);
          if (provider.blockUntil > Date.now() || provider.usage.requests >= provider.usage.budget) {
            stillMissing.push(...codes.slice(i + 10));
            break;
          }
        }
      }
    } else {
      stillMissing.push(...codes);
    }

    if (stillMissing.length && publicEnabled()) {
      const uniqueMissing = [...new Set(stillMissing)];
      const concurrency = 4;
      for (let i = 0; i < uniqueMissing.length; i += concurrency) {
        const slice = uniqueMissing.slice(i, i + concurrency);
        await Promise.all(
          slice.map(async (c) => {
            try {
              const d = await publicMarket.fetchDailyKLines(c, { limit: 65, adjust: 'forward' });
              if (d.item.length >= 2) {
                map.set(c, { bars: d.item, name: d.name, source: d.source });
              }
            } catch (e) {
              errors.push(`${c} 日K：${e.message}`);
            }
          }),
        );
      }
    }
    return map;
  }

  function resolveKnownStock(query) {
    const q = String(query || '').trim();
    const direct = normalizeStockInput(q);
    const r = review();
    const extraDev = Object.values(r.deviations ?? {}).flatMap((d) => d?.item ?? []);
    const extraMon = Object.values(r.anomalies ?? {}).flatMap((a) => a?.monitor?.item ?? []);
    const extraDragon = Object.values(r.dragonDays ?? {}).flatMap((d) => d?.item ?? []);
    const catalogPool = [
      ...(state().market?.pool?.item ?? []),
      ...(state().market?.broken?.item ?? []),
      ...(state().market?.down?.item ?? []),
      ...(state().boards?.['hot:day']?.item ?? []),
      ...(state().boards?.['skyrocket:day']?.item ?? []),
      ...(state().watchlist ?? []),
      ...extraDev,
      ...extraMon,
      ...extraDragon,
    ];
    if (direct) {
      const hit = catalogPool.find((x) => x.thscode === direct && x.name && x.name !== direct);
      return { thscode: direct, name: hit?.name || '' };
    }
    const byName = catalogPool.find((x) => x.name && x.name.includes(q));
    if (byName && /^\d{6}\.(SH|SZ|BJ)$/.test(byName.thscode)) {
      return { thscode: byName.thscode, name: byName.name };
    }
    return null;
  }

  const actions = {
    async sectorHistory(p) {
      if (!/^\d{6}\.(TI|SH|SZ)$/.test(p.thscode)) throw Error('板块代码无效');
      const end = Date.parse(E.shDate(Date.now()) + 'T23:59:59+08:00'),
        start = end - 400 * 86400000;
      state().sectorHistory ??= {};
      const old = state().sectorHistory[p.thscode];
      if (!old || Date.now() - old.receivedAt > 300000) {
        const d = await provider.request('indexHistory', {
          thscode: p.thscode,
          interval: '1d',
          start,
          end,
        });
        state().sectorHistory[p.thscode] = { ...d, item: E.validateBars(d.item) };
      }
      save();
      return state().sectorHistory[p.thscode];
    },

    async sectorRange(p) {
      if (!['industry', 'cn_concept'].includes(p.tag) || ![5, 20, 60].includes(p.days))
        throw Error('板块区间无效');
      const rows = (state().sectors?.[p.tag]?.item ?? [])
        .map((r) => ({ ...r, range_pct: null, range_turnover: null, range_end: null }))
        .sort((a, b) => (b.turnover ?? 0) - (a.turnover ?? 0))
        .slice(0, Math.max(1, Math.min(100, Number(p.limit) || 90)));
      const errors = [];
      let covered = 0;
      state().sectorHistory ??= {};
      const now = Date.now(),
        today = E.shDate(now),
        cutoff = Date.parse(today + 'T15:00:00+08:00'),
        end = Date.parse(today + 'T23:59:59+08:00'),
        start = end - 400 * 86400000;
      for (let i = 0; i < rows.length; i += 10) {
        const batch = rows.slice(i, i + 10);
        try {
          const d = await provider.request('indexHistoryBatch', {
            thscodes: batch.map((r) => r.thscode).join(','),
            interval: '1d',
            start,
            end,
          });
          for (const r of batch) {
            const h = d.item.find((v) => v.thscode === r.thscode);
            if (!h || !Array.isArray(h.item)) {
              errors.push(r.thscode + ' 未返回历史组');
              continue;
            }
            state().sectorHistory[r.thscode] = { ...h, receivedAt: Date.now() };
            const bars = E.validateBars(h.item)
              .filter(
                (b) =>
                  E.shDate(b.date_ms) < today ||
                  (now >= cutoff && E.shDate(b.date_ms) === today),
              )
              .sort((a, b) => a.date_ms - b.date_ms);
            if (bars.length > p.days) {
              const last = bars.at(-1),
                base = bars.at(-1 - p.days);
              if (!(base.close_price > 0)) continue;
              r.range_pct = (last.close_price / base.close_price - 1) * 100;
              r.range_turnover = bars
                .slice(-p.days)
                .reduce((s, b) => (Number.isFinite(b.turnover) ? s + b.turnover : NaN), 0);
              r.range_end = E.shDate(last.date_ms);
              covered++;
            }
          }
        } catch (e) {
          errors.push('批次' + (i / 10 + 1) + '：' + e.message);
          if (provider.blockUntil > Date.now() || provider.usage.requests >= provider.usage.budget)
            break;
        }
      }
      state().sectorRanges ??= {};
      state().sectorRanges[p.tag + ':' + p.days] = {
        item: rows,
        covered,
        total: rows.length,
        errors,
        receivedAt: Date.now(),
        days: p.days,
      };
      save();
      return state();
    },

    async dragonMembership(p) {
      if (!/^\d{6}\.(TI|SH|SZ)$/.test(p.thscode)) throw Error('板块代码无效');
      const r = review();
      if (r.memberships.length >= 8 && !r.memberships.some((v) => v.thscode === p.thscode))
        throw Error('最多比较8个板块');
      const names = (
        await provider.request('catalog', {
          tag: p.tag === 'industry' ? 'industry' : 'cn_concept',
        })
      ).item;
      const name = names.find((v) => v.thscode === p.thscode)?.name;
      if (!name) throw Error('目录中无此板块');
      const m = await provider.request('members', { thscode: p.thscode });
      r.memberships = r.memberships.filter((v) => v.thscode !== p.thscode);
      r.memberships.push({ ...m, name, thscode: p.thscode });
      save();
      return state();
    },

    async dragonRemove(p) {
      const r = review();
      r.memberships = r.memberships.filter((v) => v.thscode !== p.thscode);
      save();
      return state();
    },

    async dragonDay(p) {
      const date = R.day(p.date),
        r = review();
      const d = await provider.request('dragon', { date, board_type: 'all' });
      if (d.trade_date !== date) throw Error('响应交易日不符');
      r.dragonDays[date] = d;
      save();
      return d;
    },

    async dragonSeats(p) {
      const code = E.code(p.thscode);
      const date = R.day(p.date);
      const r = review();
      r.dragonSeats ??= {};
      const warnings = [];
      let thsInst = null;
      let pubSeats = null;

      await Promise.all([
        (async () => {
          if (!hasFinancialKey()) return;
          try {
            thsInst = await provider.request('dragonInstitution', {
              thscode: code,
              date,
              ...(p.range_days ? { range_days: Number(p.range_days) } : {}),
            });
          } catch (e) {
            warnings.push('同花顺机构席位：' + e.message);
          }
        })(),
        (async () => {
          if (!publicEnabled()) return;
          try {
            pubSeats = await publicMarket.fetchDragonSeats(code, date);
          } catch (e) {
            warnings.push('公开席位明细：' + e.message);
          }
        })(),
      ]);

      const dayRows = (r.dragonDays?.[date]?.item ?? []).filter((x) => x.thscode === code);
      const primaryDayRow = dayRows.find((x) => x.range_days === 1) || dayRows[0] || null;
      const thsItems = thsInst?.item ?? [];

      let boards = [];
      let sources = [];
      if (pubSeats?.boards?.length) {
        sources.push(pubSeats.source);
        if (thsItems.length) sources.push('同花顺 Financial-API 机构汇总');
        boards = pubSeats.boards.map((b) => {
          const inst =
            thsItems.find((x) => x.range_days === b.rangeDays) ||
            (thsItems.length === 1 ? thsItems[0] : null);
          const dayMatch =
            dayRows.find((x) => x.range_days === b.rangeDays) || primaryDayRow;
          return {
            ...b,
            hasSeatAmounts: true,
            limitReason: dayMatch?.limit_reason || '',
            orgSummary: inst
              ? {
                  orgBuyValue: inst.org_buy_value,
                  orgSellValue: inst.org_sell_value,
                  orgNetValue: inst.org_net_value,
                  orgBuyNum: inst.org_buy_num,
                  orgSellNum: inst.org_sell_num,
                  orgNetRate: inst.org_net_rate,
                  buyDepartments: inst.buy_departments ?? [],
                  sellDepartments: inst.sell_departments ?? [],
                }
              : null,
          };
        });
      } else if (thsItems.length) {
        sources.push('同花顺 Financial-API（席位名单与机构汇总）');
        boards = thsItems.map((inst) => {
          const dayMatch =
            dayRows.find((x) => x.range_days === inst.range_days) || primaryDayRow;
          return {
            explanation: dayMatch?.limit_reason || `${inst.range_days ?? 1}日龙虎榜`,
            rangeDays: inst.range_days ?? 1,
            closePrice: null,
            changeRate:
              typeof dayMatch?.change === 'number' ? dayMatch.change * 100 : null,
            accumAmount: dayMatch?.amount ?? null,
            totalBuy: dayMatch?.buy_value ?? inst.org_buy_value ?? null,
            totalSell: dayMatch?.sell_value ?? inst.org_sell_value ?? null,
            totalNet: dayMatch?.net_value ?? inst.org_net_value ?? null,
            hasSeatAmounts: false,
            amountsNote:
              '同花顺公开接口返回买卖前5营业部名单与机构汇总金额，不含单营业部买卖额；开启连接设置中的「公开行情补充源」可显示逐席位买入/卖出明细。',
            buySeats: (inst.buy_departments ?? []).map((d) => ({
              deptCode: d.department_id || '',
              deptName: d.name || d.department_id || '未知营业部',
              buy: null,
              sell: null,
              net: null,
              side: 'buy',
            })),
            sellSeats: (inst.sell_departments ?? []).map((d) => ({
              deptCode: d.department_id || '',
              deptName: d.name || d.department_id || '未知营业部',
              buy: null,
              sell: null,
              net: null,
              side: 'sell',
            })),
            orgSummary: {
              orgBuyValue: inst.org_buy_value,
              orgSellValue: inst.org_sell_value,
              orgNetValue: inst.org_net_value,
              orgBuyNum: inst.org_buy_num,
              orgSellNum: inst.org_sell_num,
              orgNetRate: inst.org_net_rate,
              buyDepartments: inst.buy_departments ?? [],
              sellDepartments: inst.sell_departments ?? [],
            },
          };
        });
      }

      const payload = {
        thscode: code,
        name: p.name || primaryDayRow?.name || state().watchlist.find((x) => x.thscode === code)?.name || code,
        date,
        boards,
        warnings,
        source: sources.join(' + ') || '未获取到席位明细',
        receivedAt: Date.now(),
      };
      r.dragonSeats[`${code}:${date}`] = payload;
      // Keep cache bounded to recent 60 stocks
      const keys = Object.keys(r.dragonSeats);
      if (keys.length > 60) delete r.dragonSeats[keys[0]];
      save();
      return payload;
    },

    async dragonDept(p) {
      const id = String(p.department_id || '').trim();
      if (!id || id.length > 64) throw Error('营业部ID无效');
      const [classicRes, historyRes] = await Promise.allSettled([
        provider.request('dragonDeptClassic', { department_id: id }),
        provider.request('dragonDeptHistory', {
          department_id: id,
          page: 1,
          size: 20,
          sort_field: 'trade_date',
          sort_dir: 'desc',
        }),
      ]);
      return {
        department_id: id,
        classic: classicRes.status === 'fulfilled' ? classicRes.value : null,
        history: historyRes.status === 'fulfilled' ? historyRes.value : null,
        errors: [
          ...(classicRes.status === 'rejected' ? [classicRes.reason.message] : []),
          ...(historyRes.status === 'rejected' ? [historyRes.reason.message] : []),
        ],
      };
    },

    async dragon(p) {
      const start = R.day(p.start),
        end = R.day(p.end);
      if (end < start || Date.parse(end) - Date.parse(start) > 100 * 86400000)
        throw Error('龙虎榜区间须为0–100自然日');
      const cal = await provider.request('calendar', {
        start_date: start.replaceAll('-', ''),
        end_date: end.replaceAll('-', ''),
      });
      const dates = [...new Set(cal.item.map((v) => E.shDate(v.date_ms)))].sort();
      if (dates.length > 60) throw Error('最多60交易日');
      const r = review(),
        errors = [];
      for (const date of dates) {
        if (r.dragonDays[date] && Date.now() - r.dragonDays[date].receivedAt < 3600000)
          continue;
        try {
          const d = await provider.request('dragon', { date, board_type: 'all' });
          if (d.trade_date !== date) throw Error('响应交易日不符，拒绝混入');
          r.dragonDays[date] = d;
          save();
        } catch (e) {
          errors.push({ date, message: e.message });
          if (provider.blockUntil > Date.now() || provider.usage.requests >= provider.usage.budget)
            break;
        }
      }
      r.dragonQuery = { start, end, dates, errors };
      save();
      return state();
    },

    async dragonData() {
      const r = review(),
        q = r.dragonQuery ?? { dates: [] };
      const subset = {};
      for (const d of q.dates) if (r.dragonDays[d]) subset[d] = r.dragonDays[d];
      return {
        ...R.dragonAggregate(subset, r.memberships),
        expected: q.dates.length,
        complete: Object.keys(subset).length === q.dates.length && q.dates.length > 0,
        query: q,
      };
    },

    async news(p) {
      const r = review(),
        code = p.thscode ? E.code(p.thscode) : '',
        date = R.day(p.date),
        key = code || 'market';
      const old = r.news[key] ?? { item: [], offset: 'first', seq: '0', exhausted: false };
      const more = p.more === true;
      if (more && old.exhausted) return old;
      const params = code
        ? { thscode: code, offset: more ? old.offset : 'first', size: 100 }
        : { tag_id: 21103, seq: more ? old.seq : '0' };
      const d = await provider.request(code ? 'stockNews' : 'flash', params);
      const normalized = d.item.map((v) => ({
        ...v,
        newsTime: code ? v.publish_time_ms : v.create_time_ms,
        relatedCode: code || null,
      }));
      const item = R.dedupe([...old.item, ...normalized], (v) => v.id)
        .sort((a, b) => (b.newsTime ?? 0) - (a.newsTime ?? 0))
        .slice(0, 20000);
      r.news[key] = {
        item,
        offset: d.offset ?? old.offset,
        seq: d.item.at(-1)?.seq ?? old.seq,
        exhausted: code ? d.has_more === false : d.item.length === 0,
        receivedAt: Date.now(),
        has_more: d.has_more,
        date,
      };
      save();
      return r.news[key];
    },

    async anomalies(p) {
      const date = R.day(p.date),
        r = review(),
        errors = [];
      let analysis = null,
        monitor = null,
        flash = null;
      try {
        analysis = await provider.request('analysis', {
          begin_date: date,
          end_date: date,
          ...(p.thscode ? { thscode: E.code(p.thscode) } : {}),
        });
      } catch (e) {
        errors.push('解读：' + e.message);
      }
      try {
        monitor = await collect('monitor', {
          state: date === E.shDate(Date.now()) ? 'current' : 'history',
          size: 30,
        });
      } catch (e) {
        errors.push('监控：' + e.message);
      }
      try {
        flash = await provider.request('flash', { tag_id: 21111, seq: p.seq || '0' });
      } catch (e) {
        errors.push('异动快讯：' + e.message);
      }
      const key = date + ':' + (p.thscode || '');
      const old = r.anomalies?.[key];
      r.anomalies ??= {};
      r.anomalies[key] = {
        date,
        code: p.thscode || '',
        analysis: analysis ?? old?.analysis,
        monitor: monitor ?? old?.monitor,
        flash: flash
          ? {
              ...flash,
              item: R.dedupe([...(old?.flash?.item ?? []), ...flash.item], (v) => v.id),
              seq: flash.item.at(-1)?.seq ?? '0',
            }
          : old?.flash,
        errors,
        receivedAt: Date.now(),
      };
      if (r.reminders && date === E.shDate(Date.now())) {
        const known = new Set(r.seen),
          fresh = [];
        for (const v of analysis?.item ?? []) {
          const id = 'a:' + v.analysis_id;
          if (!known.has(id)) {
            known.add(id);
            fresh.push(v.tag_name || '新增异动解读');
          }
        }
        for (const v of monitor?.item ?? []) {
          const id = 'm:' + R.monitorKey(v);
          if (!known.has(id)) {
            known.add(id);
            fresh.push((v.name || v.thscode || '未知标的') + ' ' + v.monitor_label);
          }
        }
        for (const v of flash?.item ?? []) {
          const id = 'f:' + v.id;
          if (E.shDate(v.create_time_ms) !== date) continue;
          if (!known.has(id)) {
            known.add(id);
            fresh.push(v.title);
          }
        }
        r.seen = [...known].slice(-20000);
        if (fresh.length)
          notify('异动提醒 · 新增 ' + fresh.length + ' 条', fresh.slice(0, 3).join('；'));
      }
      save();
      return r.anomalies[key];
    },

    async deviationCalc(p = {}) {
      const targetDate = R.day(p.date || E.shDate(Date.now()));
      const nextIndexPct = Number.isFinite(Number(p.nextIndexPct)) ? Number(p.nextIndexPct) : 0;
      const errors = [];
      const r = review();
      r.deviations ??= {};

      // Single-stock query mode
      if (p.singleCode && String(p.singleCode).trim()) {
        let resolved = resolveKnownStock(p.singleCode);
        if ((!resolved || !resolved.name) && hasFinancialKey()) {
          try {
            const sr = await provider.request('search', {
              q: resolved ? resolved.thscode.slice(0, 6) : String(p.singleCode).trim(),
              asset_type: 'a-share',
              limit: 5,
            });
            const exact = resolved
              ? sr.item.find((x) => x.thscode === resolved.thscode) || sr.item[0]
              : sr.item[0];
            if (exact) resolved = { thscode: resolved?.thscode || exact.thscode, name: exact.name || resolved?.name || '' };
          } catch (e) {
            errors.push('名称检索：' + e.message);
          }
        }
        if (!resolved) throw Error('请输入有效的6位A股代码（如 000721 或 000721.SZ）或先配置行情密钥按名称搜索');

        const info = Deviation.classifyBoard(resolved.thscode, resolved.name);
        const [benchMap, stockMap] = await Promise.all([
          fetchBenchBars([info.benchmark, info.fallbackBenchmark], targetDate, errors),
          fetchStockDailyBatch([resolved.thscode], targetDate, errors),
        ]);
        const stockData = stockMap.get(resolved.thscode);
        const bench = benchMap.get(info.benchmark) || benchMap.get(info.fallbackBenchmark);
        if (!stockData?.bars?.length) throw Error(`未获取到 ${resolved.thscode} 的历史日K数据`);
        if (!bench?.bars?.length) throw Error(`未获取到基准指数 ${info.benchmark} 的历史日K数据`);

        const calc = Deviation.computeDeviation({
          thscode: resolved.thscode,
          name: resolved.name || stockData.name || resolved.thscode,
          stockBars: stockData.bars,
          indexBars: bench.bars,
          targetDate,
          benchmarkCode: bench.code,
          benchmarkName: bench.name,
          nextIndexPct,
          meta: { dataSource: `${stockData.source} · 基准 ${bench.name}(${bench.code})` },
        });
        r.deviationSingle = { ...calc, receivedAt: Date.now(), errors };
        save();
        return r.deviationSingle;
      }

      // Hot-stock ranking mode
      const limit = Math.max(5, Math.min(60, Number(p.limit) || 30));
      const candidateMap = new Map();
      const addCandidate = (thscode, name, meta = {}) => {
        if (!/^\d{6}\.(SH|SZ|BJ)$/.test(thscode)) return;
        const old = candidateMap.get(thscode);
        if (!old) {
          candidateMap.set(thscode, { thscode, name: name || thscode, meta });
        } else {
          if ((!old.name || old.name === old.thscode) && name) old.name = name;
          if (!old.meta.boardTag && meta.boardTag) old.meta.boardTag = meta.boardTag;
          if (!old.meta.concept && meta.concept) old.meta.concept = meta.concept;
        }
      };

      // Pull fresh candidates if requested or cache is thin and key exists
      if (hasFinancialKey() && (p.refreshCandidates || !state().market?.pool?.item?.length)) {
        const dMs = Date.parse(targetDate + 'T00:00:00+08:00');
        try {
          const poolRes = await provider.request('pool', {
            date_ms: dMs,
            page: 1,
            size: 100,
            sort_field: 'continue_day_cnt',
            sort_dir: 'desc',
          });
          for (const x of poolRes.item)
            addCandidate(x.thscode, x.name, {
              boardTag: x.continue_day_text || (x.continue_day_cnt > 1 ? `${x.continue_day_cnt}连板` : '首板'),
              concept: (x.limit_up_reason || '').split('+')[0].slice(0, 12),
            });
        } catch (e) {
          errors.push('涨停池候选：' + e.message);
        }
        try {
          const hotRes = await provider.request('hot', { period: 'day', limit: 40 });
          for (const x of hotRes.item) addCandidate(x.thscode, x.name, {});
        } catch (e) {
          errors.push('热股榜候选：' + e.message);
        }
      }

      // Merge cached sources
      for (const x of state().market?.pool?.item ?? [])
        addCandidate(x.thscode, x.name, {
          boardTag: x.continue_day_text || (x.continue_day_cnt > 1 ? `${x.continue_day_cnt}连板` : '首板'),
          concept: (x.limit_up_reason || '').split('+')[0].slice(0, 12),
        });
      for (const x of state().market?.broken?.item ?? [])
        addCandidate(x.thscode, x.name, {
          concept: (x.limit_up_reason || '').split('+')[0].slice(0, 12),
        });
      for (const x of r.anomalies?.[targetDate + ':']?.monitor?.item ?? [])
        if (x.thscode) addCandidate(x.thscode, x.name, { monitorLabel: x.monitor_label });
      for (const x of state().boards?.['hot:day']?.item ?? []) addCandidate(x.thscode, x.name, {});
      for (const x of state().boards?.['skyrocket:day']?.item ?? []) addCandidate(x.thscode, x.name, {});
      for (const x of state().watchlist ?? []) addCandidate(x.thscode, x.name, {});
      for (const c of Array.isArray(p.codes) ? p.codes : []) {
        const norm = normalizeStockInput(c);
        if (norm) addCandidate(norm, '', {});
      }

      const candidates = [...candidateMap.values()].slice(0, limit);
      if (!candidates.length) {
        throw Error('暂无候选热门股：请先获取当日复盘/热股榜、添加自选，或在上方输入单个股票代码直接测算');
      }

      const benchCodes = new Set();
      for (const c of candidates) {
        const info = Deviation.classifyBoard(c.thscode, c.name);
        benchCodes.add(info.benchmark);
        benchCodes.add(info.fallbackBenchmark);
      }

      const [benchMap, stockMap] = await Promise.all([
        fetchBenchBars([...benchCodes], targetDate, errors),
        fetchStockDailyBatch(
          candidates.map((c) => c.thscode),
          targetDate,
          errors,
        ),
      ]);

      const rows = [];
      for (const c of candidates) {
        const stockData = stockMap.get(c.thscode);
        const info = Deviation.classifyBoard(c.thscode, c.name || stockData?.name || '');
        const bench = benchMap.get(info.benchmark) || benchMap.get(info.fallbackBenchmark);
        if (!stockData?.bars?.length || !bench?.bars?.length) continue;
        const calc = Deviation.computeDeviation({
          thscode: c.thscode,
          name: c.name && c.name !== c.thscode ? c.name : stockData.name || c.thscode,
          stockBars: stockData.bars,
          indexBars: bench.bars,
          targetDate,
          benchmarkCode: bench.code,
          benchmarkName: bench.name,
          nextIndexPct,
          meta: { ...c.meta, dataSource: stockData.source },
        });
        if (!calc.insufficient) rows.push(calc);
      }

      rows.sort((a, b) => (b.maxDevPct ?? -999) - (a.maxDevPct ?? -999));
      const payload = {
        date: targetDate,
        item: rows,
        totalCandidates: candidates.length,
        covered: rows.length,
        errors,
        receivedAt: Date.now(),
        source: hasFinancialKey()
          ? '前复权日K偏离值测算（同花顺 Financial-API + 基准指数）'
          : '前复权日K偏离值测算（公开日K补充源 + 交易所基准指数）',
      };
      r.deviations[targetDate] = payload;
      save();
      return payload;
    },

    async anomalyToggle(p) {
      review().reminders = p.enabled === true;
      save();
      return state();
    },

    async minuteData(p) {
      const code = E.code(p.thscode);
      const r = review();
      const interval = ['1m', '5m', '15m', '30m', '60m'].includes(p.interval) ? p.interval : '1m';

      // Multi-minute candlesticks (5m/15m/30m/60m)
      if (interval !== '1m') {
        if (!publicEnabled()) {
          return {
            date: p.date || null,
            dates: [],
            bars: [],
            gaps: [],
            interval,
            imported: false,
            isPublic: false,
            publicEnabled: false,
            source: '公开补充源已关闭',
            reasonIfEmpty:
              '同花顺 Financial-API 仅对外开放日线（1d），未开放A股分钟K；请在「连接设置」开启「公开行情补充源」即可查看 5/15/30/60 分钟K。',
          };
        }
        const klt = Number(interval.slice(0, -1));
        const cacheKey = `${code}:${klt}`;
        const cached = minKlineCache.get(cacheKey);
        const ttl = E.session(Date.now()) ? 30000 : 300000;
        let data = cached && !p.forceRefresh && Date.now() - cached.fetchedAt < ttl ? cached : null;
        let publicError = '';
        if (!data) {
          try {
            const fetched = await publicMarket.fetchMinuteKLines(code, { klt, limit: 240 });
            data = { ...fetched, fetchedAt: Date.now() };
            minKlineCache.set(cacheKey, data);
          } catch (e) {
            publicError = e.message;
          }
        }
        const bars = data?.bars ?? [];
        const latestDate = bars.length ? E.shDate(bars.at(-1).date_ms) : null;
        return {
          date: latestDate,
          dates: [...new Set(bars.map((v) => E.shDate(v.date_ms)))].sort().reverse(),
          bars,
          gaps: [],
          interval,
          imported: false,
          isPublic: true,
          publicEnabled: true,
          source: data?.source || `公开分钟K补充源（${interval}）`,
          publicError,
          reasonIfEmpty: publicError || '暂未返回该周期分钟K数据',
        };
      }

      // 1-minute intraday / minute replay
      const sample = E.samplesToMinutes(state().samples[code] ?? []);
      const imports = r.imports[code] ?? {};
      const sampleDates = [...new Set(sample.bars.map((v) => E.shDate(v.date_ms)))];
      const importDates = Object.keys(imports);

      let pub = intradayCache.get(code) || null;
      const ttl = E.session(Date.now()) ? 25000 : 300000;
      let publicError = '';
      const shouldFetchPublic =
        publicEnabled() &&
        p.preferSource !== 'local' &&
        (p.fetchRemote === true || p.forceRefresh === true) &&
        (!pub || p.forceRefresh === true || Date.now() - pub.fetchedAt > ttl);

      if (shouldFetchPublic) {
        try {
          const fetched = await publicMarket.fetchIntraday(code, { ndays: 5 });
          pub = { ...fetched, fetchedAt: Date.now() };
          intradayCache.set(code, pub);
        } catch (e) {
          publicError = e.message;
        }
      }

      const pubDates = pub?.dates ?? [];
      const dates = [...new Set([...importDates, ...pubDates, ...sampleDates])].sort().reverse();
      const date = p.date ? R.day(p.date) : dates[0] ?? null;

      const imported = date ? imports[date] : null;
      const pubBars = date && pub?.days?.[date] ? pub.days[date] : null;
      const sampleBars = date ? sample.bars.filter((v) => E.shDate(v.date_ms) === date) : [];

      let bars = [];
      let source = '';
      let isPublic = false;
      let isImported = false;

      if (imported) {
        bars = imported.bars;
        source = '用户导入同花顺CSV · 单分钟量/股';
        isImported = true;
      } else if (p.preferSource !== 'local' && pubBars?.length) {
        bars = pubBars;
        source = pub.source;
        isPublic = true;
      } else if (sampleBars.length) {
        bars = sampleBars;
        source = 'Financial-API 本机快照采样 · 量差分近似';
      } else {
        source = publicEnabled()
          ? '尚无该日分时记录'
          : '公开分时补充源已关闭 · 仅本机采样/CSV';
      }

      const gaps = [];
      for (let i = 1; i < bars.length; i++) {
        const a = bars[i - 1].date_ms,
          b = bars[i].date_ms;
        let n = 0;
        for (let t = a + 60000; t < b; t += 60000) if (E.session(t)) n++;
        if (n) gaps.push({ from: a, to: b, missingMinutes: n });
      }

      let reasonIfEmpty = '';
      if (!bars.length) {
        if (publicError) {
          reasonIfEmpty = `公开分时补充源请求失败：${publicError}。说明：同花顺 Financial-API 仅开放日线(1d)，未对外开放A股分时。`;
        } else if (!publicEnabled()) {
          reasonIfEmpty =
            '同花顺 Financial-API 未对外开放A股分时/分钟K，且已关闭「公开行情补充源」。可在连接设置中重新开启，或在盘中采样/导入分时CSV。';
        } else if (date && pubDates.length && !pubDates.includes(date)) {
          reasonIfEmpty = `所选日期 ${date} 超出公开分时源最近5个交易日范围（可选：${pubDates.join('、')}），更早日期可导入本地分时CSV回放。`;
        } else {
          reasonIfEmpty = '暂无该交易日分时数据，可点击「获取分时」或切换已存交易日。';
        }
      }

      return {
        date,
        dates,
        bars,
        gaps,
        interval: '1m',
        source,
        imported: isImported,
        isPublic,
        publicEnabled: publicEnabled(),
        publicError,
        hasLocalSamples: sampleBars.length > 0,
        reasonIfEmpty,
      };
    },

    async importMinutes(p) {
      const code = E.code(p.thscode),
        date = R.day(p.date);
      const result = await dialog.showOpenDialog(win(), {
        title: '导入同花顺真实分时CSV（每分钟量，非累计量）',
        properties: ['openFile'],
        filters: [{ name: '分时CSV/TSV', extensions: ['csv', 'tsv', 'txt'] }],
      });
      if (result.canceled) return { canceled: true };
      const fs = require('node:fs');
      if (fs.statSync(result.filePaths[0]).size > 8 * 1024 * 1024)
        throw Error('文件上限8MB');
      const bytes = fs.readFileSync(result.filePaths[0]);
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        text = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
      }
      const bars = R.importMinutes(text, code, date, p.volumeUnit);
      const r = review();
      r.imports[code] ??= {};
      if (r.imports[code][date]) {
        const c = await dialog.showMessageBox(win(), {
          type: 'question',
          message: '该日期已有导入记录，是否替换？原记录备份在工作台 .bak。',
          buttons: ['取消', '替换'],
          defaultId: 0,
          cancelId: 0,
        });
        if (c.response !== 1) return { canceled: true };
      }
      r.imports[code][date] = {
        bars,
        receivedAt: Date.now(),
        source: '用户选择同花顺导出CSV',
        volumeUnit: 'shares',
      };
      save();
      return { count: bars.length, date };
    },
  };
  return actions;
};
