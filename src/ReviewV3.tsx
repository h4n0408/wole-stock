import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KLineChart } from './components/KLineChart';
import type { Stock } from './Desk';
import './v3.css';

const api = (name: string, p: any = {}) => window.terminal.call(name, p);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
const dt = (t: number) =>
  Number.isFinite(t)
    ? new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    : '时间缺失';
const day = (t: number) =>
  Number.isFinite(t)
    ? new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
    : '';
const money = (v: any) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.abs(v) >= 1e8
      ? (v / 1e8).toFixed(2) + '亿'
      : Math.abs(v) >= 1e4
        ? (v / 1e4).toFixed(0) + '万'
        : v.toFixed(0)
    : '—';
const moneyYi = (v: any) =>
  typeof v === 'number' && Number.isFinite(v) ? (v / 1e8).toFixed(2) + '亿' : '—';
const signed = (v: any) =>
  typeof v === 'number' && Number.isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(2) + '%' : '—';
const color = (v: any) => (v > 0 ? '#f05d72' : v < 0 ? '#29b99c' : '#8b9bb0');
const line = (b: any) => ({
  time: new Date(b.date_ms).toISOString(),
  open: b.open_price,
  high: b.high_price,
  low: b.low_price,
  close: b.close_price,
  volume: b.volume ?? 0,
  amount: b.turnover ?? 0,
  previous_close: b.previous_close,
  avg_price: b.avg_price ?? undefined,
});

function ErrorNote({ error }: { error: string }) {
  return error ? (
    <p className="detail-error" role="alert">
      {error}
    </p>
  ) : null;
}

export function NewsTimeline({
  s,
  code = '',
  date,
  onTime,
  open,
  selectedTime,
}: {
  s: any;
  code?: string;
  date: string;
  onTime?: (t: number) => void;
  open?: (s: Stock) => void;
  selectedTime?: number;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [query, setQuery] = useState(''),
    [start, setStart] = useState('00:00'),
    [end, setEnd] = useState('23:59'),
    [asc, setAsc] = useState(true),
    [selected, setSelected] = useState<string>('');
  const data = s.review3?.news?.[code || 'market'];
  const generation = useRef(0);
  async function load(more = false) {
    const g = ++generation.current;
    setBusy(true);
    setError('');
    try {
      await api('news', { thscode: code || undefined, date, more });
    } catch (e: any) {
      if (g === generation.current) setError(e.message);
    } finally {
      if (g === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    generation.current++;
    setError('');
    setSelected('');
    if (code && s.connection.hasKey) load();
    return () => {
      generation.current++;
    };
  }, [code, date, s.connection.hasKey]);
  const rows = (data?.item ?? [])
    .filter((r: any) => {
      const t = r.newsTime;
      const hh = Number.isFinite(t)
        ? new Date(t).toLocaleTimeString('en-GB', {
            timeZone: 'Asia/Shanghai',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '';
      return (
        day(t) === date &&
        hh >= start &&
        hh <= end &&
        `${r.title} ${r.summary}`.includes(query)
      );
    })
    .sort((a: any, b: any) => (asc ? a.newsTime - b.newsTime : b.newsTime - a.newsTime));
  useEffect(() => {
    if (selectedTime === undefined || !rows.length) return;
    const nearest = rows.reduce(
      (best: any, r: any) =>
        Math.abs(r.newsTime - selectedTime) < Math.abs(best.newsTime - selectedTime)
          ? r
          : best,
      rows[0],
    );
    setSelected(nearest.id);
  }, [selectedTime, rows.length, date]);
  return (
    <section className="news-panel" aria-label={code ? '所选个股资讯' : '资讯时间线'}>
      {selectedTime !== undefined && (
        <p className="coverage">
          图上定位：{dt(selectedTime)} · 最近时间邻近资讯已标亮，可能相距较远。
        </p>
      )}
      <div className="desk-title">
        <h3>{code ? code + ' · 个股资讯' : '市场资讯时间线'}</h3>
        <button disabled={busy} onClick={() => load()}>
          刷新资讯
        </button>
        <button disabled={busy || data?.exhausted} onClick={() => load(true)}>
          加载更早资讯
        </button>
      </div>
      <div className="v3-controls">
        <b>{date}</b>
        <input
          aria-label="资讯开始时间"
          type="time"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        <span>至</span>
        <input
          aria-label="资讯结束时间"
          type="time"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
        <input
          aria-label="资讯关键词"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="板块 / 个股 / 关键词"
        />
        <button onClick={() => setAsc(!asc)}>{asc ? '时间正序 ↑' : '时间倒序 ↓'}</button>
      </div>
      <ErrorNote error={error} />
      <p className="coverage">
        同花顺 Financial-API · 上海时间 · {rows.length} 条匹配 · 缓存 {dt(data?.receivedAt)}
        {busy ? ' · 加载中…' : ''}
        <br />
        查询日期在已加载记录中筛选；源接口不接受日期参数，可逐页加载更早记录。新闻与价格仅时间对照，不等于因果。
      </p>
      <div className="news-scroll">
        {rows.length ? (
          rows.map((r: any) => (
            <button
              className={'news-event ' + (selected === r.id ? 'active' : '')}
              key={r.id}
              onClick={() => {
                setSelected(r.id);
                onTime?.(r.newsTime);
              }}
            >
              <time>{dt(r.newsTime)}</time>
              <div>
                <b>{r.title}</b>
                <p>{r.summary || '无摘要'}</p>
                <small>
                  {r.source || '同花顺快讯'}
                  {onTime ? ' · 点击定位最近已存分时点' : ''}
                </small>
                {r.relatedCode && open && (
                  <span
                    className="news-stock"
                    onClick={(e) => {
                      e.stopPropagation();
                      open({ thscode: r.relatedCode });
                    }}
                  >
                    查看 {r.relatedCode} ↗
                  </span>
                )}
              </div>
            </button>
          ))
        ) : (
          <div className="compact-empty">
            {busy ? '正在查询…' : '所选日期 / 时间暂无已加载资讯'}
            <small>可刷新或加载更早资讯；缺失记录不补造。</small>
          </div>
        )}
      </div>
    </section>
  );
}

export function MinuteReplay({
  s,
  code,
  mode = 'intraday',
  initialDate,
}: {
  s: any;
  code: string;
  mode?: string;
  initialDate?: string;
}) {
  const [data, setData] = useState<any>({ bars: [], dates: [], gaps: [] }),
    [date, setDate] = useState(initialDate || ''),
    [importDate, setImportDate] = useState(initialDate || today()),
    [unit, setUnit] = useState('shares'),
    [interval, setInterval] = useState<string>(mode === 'minute' ? '5m' : '1m'),
    [preferLocal, setPreferLocal] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [cursor, setCursor] = useState<number | undefined>();
  const generation = useRef(0),
    selectedDate = useRef(initialDate || ''),
    replayRoot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInterval(mode === 'minute' ? '5m' : '1m');
  }, [mode]);

  useEffect(() => {
    selectedDate.current = initialDate || '';
    setDate(initialDate || '');
    setData({ bars: [], dates: [], gaps: [] });
    setCursor(undefined);
    setError('');
  }, [code, initialDate]);

  async function load(
    d = selectedDate.current,
    opts: { forceRefresh?: boolean; nextInterval?: string; localOnly?: boolean } = {},
  ) {
    const g = ++generation.current;
    const iv = opts.nextInterval ?? (mode === 'intraday' ? '1m' : interval);
    const localOnly = opts.localOnly ?? preferLocal;
    setLoading(true);
    setError('');
    try {
      const r = await api('minuteData', {
        thscode: code,
        date: d || undefined,
        interval: iv,
        fetchRemote: !localOnly,
        preferSource: localOnly ? 'local' : undefined,
        forceRefresh: opts.forceRefresh === true,
      });
      if (g === generation.current) {
        setData(r);
        if (r.date && iv === '1m') setDate(r.date);
        if (r.publicError && !r.bars.length) setError(r.publicError);
      }
    } catch (e: any) {
      if (g === generation.current) setError(e.message);
    } finally {
      if (g === generation.current) setLoading(false);
    }
  }

  useEffect(() => {
    load(selectedDate.current, { nextInterval: mode === 'intraday' ? '1m' : interval });
    return () => {
      generation.current++;
    };
  }, [
    code,
    mode,
    interval,
    preferLocal,
    s.samples[code],
    s.review3?.imports?.[code],
    s.connection?.publicSupplement,
    initialDate,
  ]);

  const navigate = (t: number) => {
    setCursor(t);
    if (replayRoot.current) replayRoot.current.scrollTop = 0;
  };
  const activeInterval = mode === 'intraday' ? '1m' : interval;
  const periodLabel =
    mode === 'intraday'
      ? '分时'
      : activeInterval === '1m'
        ? '1分钟K'
        : `${activeInterval.slice(0, -1)}分钟K`;

  return (
    <div ref={replayRoot} className="minute-replay" aria-label="分时回放">
      <div className="v3-controls">
        {mode === 'minute' && (
          <div className="segmented" aria-label="分钟K周期">
            {[
              ['1m', '1分'],
              ['5m', '5分'],
              ['15m', '15分'],
              ['30m', '30分'],
              ['60m', '60分'],
            ].map(([k, label]) => (
              <button
                key={k}
                className={interval === k ? 'selected' : ''}
                onClick={() => setInterval(k)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {activeInterval === '1m' && (
          <>
            <label>
              交易日{' '}
              <select
                aria-label="分时交易日"
                value={date}
                onChange={(e) => {
                  selectedDate.current = e.target.value;
                  setDate(e.target.value);
                  setCursor(undefined);
                  load(e.target.value);
                }}
              >
                {!data.dates.length && <option value="">暂无已存分时</option>}
                {data.dates.map((d: string) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <input
              aria-label="分时查询日期"
              type="date"
              value={date || importDate}
              onChange={(e) => {
                selectedDate.current = e.target.value;
                setDate(e.target.value);
                setCursor(undefined);
                load(e.target.value);
              }}
            />
          </>
        )}
        <button
          disabled={loading}
          onClick={() => load(selectedDate.current, { forceRefresh: true })}
        >
          {loading ? '获取中…' : '刷新分时'}
        </button>
        {activeInterval === '1m' && data.hasLocalSamples && (
          <button
            className={preferLocal ? 'selected' : ''}
            onClick={() => setPreferLocal(!preferLocal)}
          >
            {preferLocal ? '切回公开分时' : '查看本机采样'}
          </button>
        )}
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await api('sampling', { enabled: !s.connection.sampling });
              await load();
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {s.connection.sampling ? '停止持续采样' : '持续采样当前股'}
        </button>
      </div>
      <ErrorNote error={error} />
      <KLineChart
        key={code + mode + activeInterval + date}
        lines={data.bars.map(line)}
        symbol={code}
        state={loading && !data.bars.length ? 'loading' : data.bars.length ? 'ready' : 'idle'}
        mode={mode === 'intraday' ? 'intraday' : 'daily'}
        periodLabel={periodLabel}
        timeZone="Asia/Shanghai"
        selectedTime={cursor}
        onSelectTime={navigate}
      />
      {!data.bars.length && data.reasonIfEmpty && (
        <p className="detail-error">{data.reasonIfEmpty}</p>
      )}
      <p className="coverage">
        {date || '无日期'} · {data.source || '尚无本地记录'} · {data.bars.length} 个数据点
        {activeInterval === '1m'
          ? ` · 内部缺 ${data.gaps.reduce((a: number, v: any) => a + v.missingMinutes, 0)} 分钟`
          : ''}
        。午休断开，缺口不插值。
      </p>
      {data.gaps.length > 0 && (
        <details>
          <summary>查看内部缺口</summary>
          {data.gaps.map((g: any) => (
            <p key={g.from}>
              {dt(g.from)} → {dt(g.to)}：缺 {g.missingMinutes} 分钟
            </p>
          ))}
        </details>
      )}
      <details className="csv-import">
        <summary>导入同花顺真实分时 CSV · 历史日期回放</summary>
        <p>
          本地导入，不联网。UTF-8 / GBK，逗号、Tab 或分号分隔；每分钟一行，成交量为该分钟量，累计量请先转换。缺失分钟保持空缺，节假日请自行核对交易日。
        </p>
        <code>
          代码,日期,时间,价格,成交量,成交额,昨收
          <br />
          600519.SH,2026-12-18,09:30,1500,100,150000,1490
        </code>
        <p>示例仅说明格式，不含内置行情；支持 thscode,date,time,price,volume 和日期时间合列。</p>
        <div className="v3-controls">
          <input
            aria-label="导入分时日期"
            type="date"
            value={importDate}
            onChange={(e) => setImportDate(e.target.value)}
          />
          <select
            aria-label="CSV成交量单位"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          >
            <option value="shares">成交量：股</option>
            <option value="lots">成交量：手（×100）</option>
          </select>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                const r = await api('importMinutes', {
                  thscode: code,
                  date: importDate,
                  volumeUnit: unit,
                });
                if (!r.canceled) {
                  selectedDate.current = importDate;
                  await load(importDate);
                  if (replayRoot.current) replayRoot.current.scrollTop = 0;
                }
              } catch (e: any) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            选择真实CSV文件
          </button>
        </div>
      </details>
      <NewsTimeline
        s={s}
        code={code}
        date={date || importDate}
        onTime={navigate}
        selectedTime={cursor}
      />
    </div>
  );
}

function weekly(rows: any[]) {
  const out: any[] = [];
  for (const b of [...rows].sort((a, b) => a.date_ms - b.date_ms)) {
    const d = new Date(day(b.date_ms) + 'T12:00:00+08:00'),
      n = d.getUTCDay();
    d.setUTCDate(d.getUTCDate() - (n === 0 ? 6 : n - 1));
    const key = day(d.getTime());
    let w = out.at(-1);
    if (!w || w.week !== key) {
      w = { ...b, week: key, volume: 0, turnover: 0 };
      out.push(w);
    }
    w.high_price = Math.max(w.high_price, b.high_price);
    w.low_price = Math.min(w.low_price, b.low_price);
    w.close_price = b.close_price;
    w.volume += b.volume ?? 0;
    w.turnover += b.turnover ?? 0;
  }
  return out;
}

export function SectorCandles({ s, sector }: { s: any; sector: Stock }) {
  const [period, setPeriod] = useState('daily'),
    [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    api('sectorHistory', { thscode: sector.thscode }).catch((e: any) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [sector.thscode]);
  const rows = s.sectorHistory?.[sector.thscode]?.item ?? [];
  return (
    <section className="sector-candles">
      <div className="desk-title">
        <h3>{sector.name} · 指数蜡烛图与量柱</h3>
        <div className="segmented">
          <button className={period === 'daily' ? 'selected' : ''} onClick={() => setPeriod('daily')}>
            板块日K
          </button>
          <button
            className={period === 'weekly' ? 'selected' : ''}
            onClick={() => setPeriod('weekly')}
          >
            板块周K
          </button>
        </div>
      </div>
      <ErrorNote error={error} />
      <KLineChart
        lines={(period === 'weekly' ? weekly(rows) : rows).map(line)}
        symbol={sector.thscode}
        mode="daily"
        timeZone="Asia/Shanghai"
        periodLabel={period === 'weekly' ? '周K' : '日K'}
      />
      <p className="coverage">
        公开指数日线；周K按上海自然周聚合 OHLC / 量额求和，末周可能未结束。成分为当前名单。
      </p>
    </section>
  );
}

// Squarified treemap: keeps every rectangle close to square so sector names fit legibly.
function squarify(items: any[], x = 0, y = 0, w = 1000, h = 600): any[] {
  if (!items.length || w <= 0 || h <= 0) return [];
  const totalWeight = items.reduce((s, r) => s + r.weight, 0);
  if (!(totalWeight > 0)) return [];
  const totalArea = w * h;
  const scaled = [...items]
    .sort((a, b) => b.weight - a.weight)
    .map((r) => ({ ...r, _area: (r.weight / totalWeight) * totalArea }));

  const out: any[] = [];
  let rx = x,
    ry = y,
    rw = w,
    rh = h;

  const worstAspect = (row: any[], side: number) => {
    if (!row.length || side <= 0) return Infinity;
    const sum = row.reduce((s, r) => s + r._area, 0);
    let maxA = 0,
      minA = Infinity;
    for (const r of row) {
      if (r._area > maxA) maxA = r._area;
      if (r._area < minA) minA = r._area;
    }
    if (minA <= 0) return Infinity;
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
  };

  const layoutRow = (row: any[]) => {
    const sum = row.reduce((s, r) => s + r._area, 0);
    if (rw >= rh) {
      // Lay out a vertical strip along the left edge
      const stripW = rh > 0 ? sum / rh : 0;
      let cy = ry;
      for (const r of row) {
        const ch = stripW > 0 ? r._area / stripW : 0;
        out.push({ ...r, x: rx, y: cy, w: stripW, h: ch });
        cy += ch;
      }
      rx += stripW;
      rw = Math.max(0, rw - stripW);
    } else {
      // Lay out a horizontal strip along the top edge
      const stripH = rw > 0 ? sum / rw : 0;
      let cx = rx;
      for (const r of row) {
        const cw = stripH > 0 ? r._area / stripH : 0;
        out.push({ ...r, x: cx, y: ry, w: cw, h: stripH });
        cx += cw;
      }
      ry += stripH;
      rh = Math.max(0, rh - stripH);
    }
  };

  let row: any[] = [];
  for (const item of scaled) {
    const side = Math.min(rw, rh);
    if (!row.length || worstAspect([...row, item], side) <= worstAspect(row, side)) {
      row.push(item);
    } else {
      layoutRow(row);
      row = [item];
    }
  }
  if (row.length) layoutRow(row);
  return out;
}

export function SectorHeat({
  s,
  tag,
  onSelect,
  viewMode = 'heat',
  query = '',
  selectedCode = '',
}: {
  s: any;
  tag: string;
  onSelect: (r: Stock) => void;
  viewMode?: 'heat' | 'rank';
  query?: string;
  selectedCode?: string;
}) {
  const [range, setRange] = useState(1),
    [localQuery, setLocalQuery] = useState(''),
    [sort, setSort] = useState('turnover'),
    [direction, setDirection] = useState('all'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [limit, setLimit] = useState(90),
    [heatCap, setHeatCap] = useState(48),
    [hovered, setHovered] = useState<any>(null);

  const effectiveQuery = (query || localQuery).trim();
  const data = range === 1 ? s.sectors?.[tag] : s.sectorRanges?.[tag + ':' + range];
  const rows = (data?.item ?? [])
    .map((r: any) => ({
      ...r,
      pct: range === 1 ? r.price_change_ratio_pct : r.range_pct,
      weight: range === 1 ? r.turnover : r.range_turnover,
    }))
    .filter(
      (r: any) =>
        `${r.name}${r.thscode}`.includes(effectiveQuery) &&
        (direction === 'all' || (direction === 'up' ? r.pct > 0 : r.pct < 0)),
    )
    .sort((a: any, b: any) =>
      sort === 'change'
        ? (b.pct ?? -Infinity) - (a.pct ?? -Infinity)
        : (b.weight ?? 0) - (a.weight ?? 0),
    );
  const validAll = rows.filter(
    (r: any) => Number.isFinite(r.weight) && r.weight > 0 && Number.isFinite(r.pct),
  );
  const heatItems = useMemo(
    () => (heatCap > 0 && !effectiveQuery ? validAll.slice(0, heatCap) : validAll),
    [validAll, heatCap, effectiveQuery],
  );
  const laidOut = useMemo(() => squarify(heatItems, 0, 0, 1000, 600), [heatItems]);

  return (
    <div className="sector-heat" aria-label={viewMode === 'heat' ? '板块矩形热图' : '板块量能榜单'}>
      <div className="v3-controls">
        <div className="segmented">
          {[1, 5, 20, 60].map((n) => (
            <button key={n} className={range === n ? 'selected' : ''} onClick={() => setRange(n)}>
              {n === 1 ? '今日' : n + '日'}
            </button>
          ))}
        </div>
        <input
          aria-label="热图板块搜索"
          placeholder="搜索板块名称或代码"
          value={localQuery}
          onChange={(e) => setLocalQuery(e.target.value)}
        />
        <select aria-label="热图排序" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="turnover">成交额排序</option>
          <option value="change">涨幅排序</option>
        </select>
        <select
          aria-label="热图方向"
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
        >
          <option value="all">全部方向</option>
          <option value="up">上涨</option>
          <option value="down">下跌</option>
        </select>
        {viewMode === 'heat' && (
          <select
            aria-label="热图显示数量"
            value={heatCap}
            onChange={(e) => setHeatCap(+e.target.value)}
          >
            <option value={30}>热图前 30 板块</option>
            <option value={48}>热图前 48 板块</option>
            <option value={80}>热图前 80 板块</option>
            <option value={0}>全部板块（{validAll.length}）</option>
          </select>
        )}
        {range > 1 && (
          <>
            <select
              aria-label="区间取数上限"
              value={limit}
              onChange={(e) => setLimit(+e.target.value)}
            >
              {[20, 50, 90, 100].map((v) => (
                <option key={v} value={v}>
                  成交额前{v}板块
                </option>
              ))}
            </select>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await api('sectorRange', { tag, days: range, limit });
                } catch (e: any) {
                  setError(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? '区间读取中…' : '获取区间'}
            </button>
          </>
        )}
      </div>
      <ErrorNote error={error} />
      <p className="coverage">
        面积 = {range === 1 ? '当日' : '区间累计'}成交额（元） · 红涨绿跌 · 覆盖{' '}
        {data?.covered ?? 0}/{data?.total ?? '—'}
        {viewMode === 'heat' && heatItems.length < validAll.length
          ? ` · 当前热图展示前 ${heatItems.length} 个（可切换全部）`
          : ''}
        {rows.length - validAll.length > 0
          ? ` · 无有效量额或涨幅未绘制 ${rows.length - validAll.length} 个`
          : ''}
        {range > 1 ? ' · 最近已返回交易日区间；按成交额选取部分板块' : ''}
      </p>
      <ErrorNote error={(data?.errors ?? []).map((v: any) => v.message ?? v).join('；')} />

      {viewMode === 'heat' ? (
        <div className="treemap-stage">
          <div className="treemap-status-bar">
            {hovered ? (
              <>
                <b>{hovered.name}</b>
                <span>{hovered.thscode}</span>
                <strong style={{ color: color(hovered.pct) }}>{signed(hovered.pct)}</strong>
                <span>成交额 {money(hovered.weight)}</span>
                {range === 1 && Number.isFinite(hovered.volume) && (
                  <span>量 {hovered.volume.toLocaleString()} 股</span>
                )}
              </>
            ) : (
              <span>悬停任意方块查看明细 · 点击板块下方展开日K/周K与成分股</span>
            )}
          </div>
          <div className="treemap treemap-full" role="group" aria-label="成交额矩形树图">
            {laidOut.map((r) => {
              const tier =
                r.w >= 95 && r.h >= 78
                  ? 'lg'
                  : r.w >= 62 && r.h >= 50
                    ? 'md'
                    : r.w >= 38 && r.h >= 28
                      ? 'sm'
                      : 'xs';
              const showPct = r.w >= 46 && r.h >= 38;
              const showTurnover = r.w >= 86 && r.h >= 82;
              const bg =
                r.pct > 0
                  ? `rgba(193,55,76,${0.4 + Math.min(Math.abs(r.pct), 10) / 18})`
                  : r.pct < 0
                    ? `rgba(24,135,113,${0.4 + Math.min(Math.abs(r.pct), 10) / 18})`
                    : 'rgba(54,70,92,0.75)';
              return (
                <button
                  key={r.thscode}
                  data-heat-sector={r.thscode}
                  className={`tile-${tier} ${selectedCode === r.thscode ? 'tile-selected' : ''}`}
                  onClick={() => onSelect(r)}
                  onMouseEnter={() => setHovered(r)}
                  onFocus={() => setHovered(r)}
                  title={`${r.name} (${r.thscode}) ${signed(r.pct)} 成交额 ${money(r.weight)}`}
                  style={{
                    left: r.x / 10 + '%',
                    top: r.y / 6 + '%',
                    width: r.w / 10 + '%',
                    height: r.h / 6 + '%',
                    background: bg,
                  }}
                >
                  <b>{r.name}</b>
                  {showPct && <span>{signed(r.pct)}</span>}
                  {showTurnover && <small>{money(r.weight)}</small>}
                </button>
              );
            })}
            {!laidOut.length && (
              <div className="compact-empty">暂无有效数据，请先点击「获取排行」或「获取区间」</div>
            )}
          </div>
        </div>
      ) : (
        <div className="volume-ranking volume-ranking-full" aria-label="板块量能排行列表">
          <div className="volume-head">
            <span>排名 / 板块</span>
            <span>涨跌幅</span>
            <span>成交额 / 成交量</span>
          </div>
          {rows.length ? (
            rows.map((r: any, i: number) => (
              <button
                key={r.thscode}
                className={selectedCode === r.thscode ? 'selected' : ''}
                onClick={() => onSelect(r)}
                data-volume-sector={r.thscode}
              >
                <span>
                  <i>{i + 1}</i>
                  {r.name}
                  <small>{r.thscode}</small>
                </span>
                <b style={{ color: color(r.pct) }}>{signed(r.pct)}</b>
                <span>
                  {money(r.weight)}
                  <small>
                    {range === 1 && Number.isFinite(r.volume)
                      ? r.volume.toLocaleString() + ' 股'
                      : '区间量额见K线'}
                  </small>
                </span>
              </button>
            ))
          ) : (
            <div className="compact-empty">暂无板块数据，请先点击「获取排行」</div>
          )}
        </div>
      )}
    </div>
  );
}

function DragonSeatsPanel({
  s,
  stock,
  date,
  open,
  onLookup,
}: {
  s: any;
  stock: { thscode: string; name?: string } | null;
  date: string;
  open: (r: Stock) => void;
  onLookup: (code: string) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [boardIdx, setBoardIdx] = useState(0),
    [manualCode, setManualCode] = useState(''),
    [deptDetail, setDeptDetail] = useState<any>(null),
    [deptBusy, setDeptBusy] = useState(false);

  const cacheKey = stock ? `${stock.thscode}:${date}` : '';
  const data = cacheKey ? s.review3?.dragonSeats?.[cacheKey] : null;
  const genRef = useRef(0);

  async function loadSeats(target = stock) {
    if (!target) return;
    const g = ++genRef.current;
    setBusy(true);
    setError('');
    setBoardIdx(0);
    setDeptDetail(null);
    try {
      await api('dragonSeats', { thscode: target.thscode, name: target.name, date });
    } catch (e: any) {
      if (g === genRef.current) setError(e.message);
    } finally {
      if (g === genRef.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (!stock) return;
    setBoardIdx(0);
    setDeptDetail(null);
    if (!data) loadSeats(stock);
  }, [stock?.thscode, date]);

  async function inspectDept(deptId: string, deptName: string) {
    if (!deptId || !s.connection.hasKey) return;
    setDeptBusy(true);
    try {
      const r = await api('dragonDept', { department_id: deptId });
      setDeptDetail({ ...r, deptName });
    } catch (e: any) {
      setError('营业部查询：' + e.message);
    } finally {
      setDeptBusy(false);
    }
  }

  const boards: any[] = data?.boards ?? [];
  const board = boards[boardIdx] || boards[0] || null;
  const maxSeatAmt = useMemo(() => {
    if (!board) return 1;
    const vals = [...(board.buySeats ?? []), ...(board.sellSeats ?? [])].flatMap((x: any) => [
      x.buy || 0,
      x.sell || 0,
    ]);
    return Math.max(1, ...vals);
  }, [board]);

  const totalBuy = board?.totalBuy ?? 0;
  const totalSell = board?.totalSell ?? 0;
  const totalVol = Math.max(1, totalBuy + totalSell);
  const buyPctBar = Math.max(5, Math.min(95, (totalBuy / totalVol) * 100));

  return (
    <section className="seat-panel" aria-label="个股龙虎榜席位详情">
      <div className="desk-title">
        <h3>
          {stock ? `${data?.name || stock.name || stock.thscode} · 龙虎榜席位` : '个股龙虎榜席位明细'}
        </h3>
        <form
          className="seat-lookup"
          onSubmit={(e) => {
            e.preventDefault();
            const raw = manualCode.trim().toUpperCase();
            let norm = raw;
            if (/^\d{6}$/.test(raw)) {
              norm = /^(6|5|900)/.test(raw)
                ? raw + '.SH'
                : /^(4|8|92)/.test(raw)
                  ? raw + '.BJ'
                  : raw + '.SZ';
            }
            if (/^\d{6}\.(SH|SZ|BJ)$/.test(norm)) {
              setError('');
              onLookup(norm);
            } else {
              setError('请输入6位代码或完整代码（如 002086 或 002086.SZ）');
            }
          }}
        >
          <input
            aria-label="按代码查龙虎榜席位"
            placeholder="查代码如 002086"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
          />
          <button type="submit" disabled={busy}>
            查席位
          </button>
        </form>
        {stock && (
          <>
            <button disabled={busy} onClick={() => loadSeats(stock)}>
              {busy ? '加载中…' : '刷新席位'}
            </button>
            <button
              onClick={() => open({ thscode: stock.thscode, name: data?.name || stock.name, reviewDate: date })}
            >
              看K线/分时 ↗
            </button>
          </>
        )}
      </div>
      <ErrorNote error={error} />
      {data?.warnings?.map((w: string, idx: number) => (
        <p key={idx} className="coverage">
          提示：{w}
        </p>
      ))}
      {!stock ? (
        <div className="compact-empty">
          点击左侧单日龙虎榜股票（或在上方输入股票代码）查看买方前5 / 卖方前5席位明细
        </div>
      ) : busy && !board ? (
        <div className="compact-empty">正在获取 {stock.thscode} ({date}) 席位明细…</div>
      ) : !board ? (
        <div className="compact-empty">
          {stock.thscode} 在 {date} 未查到龙虎榜席位记录
          <small>请确认该交易日已上榜，或在连接设置中开启「公开行情补充源」。</small>
        </div>
      ) : (
        <div className="seat-body">
          {boards.length > 1 && (
            <div className="v3-controls">
              <div className="segmented">
                {boards.map((b: any, i: number) => (
                  <button
                    key={i}
                    className={boardIdx === i ? 'selected' : ''}
                    onClick={() => setBoardIdx(i)}
                  >
                    {b.rangeDays}日榜 · {b.explanation.slice(0, 14)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="seat-summary-strip">
            <div>
              <small>证券代码</small>
              <b>{stock.thscode}</b>
            </div>
            <div>
              <small>收盘价</small>
              <b style={{ color: color(board.changeRate) }}>
                {board.closePrice != null ? board.closePrice.toFixed(2) : '—'}
              </b>
            </div>
            <div>
              <small>涨跌幅</small>
              <b style={{ color: color(board.changeRate) }}>{signed(board.changeRate)}</b>
            </div>
            <div>
              <small>成交额</small>
              <b>{money(board.accumAmount)}</b>
            </div>
            <div>
              <small>区间</small>
              <b>{board.rangeDays ?? 1}日榜</b>
            </div>
          </div>

          <div className="seat-reason">上榜理由：{board.explanation || '源未提供'}</div>

          <div className="seat-totals">
            <span className="up">总买 {money(board.totalBuy)}</span>
            <strong style={{ color: color(board.totalNet) }}>净买 {money(board.totalNet)}</strong>
            <span className="down">总卖 {money(board.totalSell)}</span>
          </div>
          <div className="seat-ratio-bar" aria-label="总买总卖比例条">
            <div className="seat-ratio-buy" style={{ width: `${buyPctBar}%` }} />
            <div className="seat-ratio-sell" style={{ width: `${100 - buyPctBar}%` }} />
          </div>

          {board.orgSummary && (
            <div className="seat-org-strip">
              <span>
                机构统计（同花顺）：买 {board.orgSummary.orgBuyNum ?? 0} 家{' '}
                <b className="up">{money(board.orgSummary.orgBuyValue)}</b> · 卖{' '}
                {board.orgSummary.orgSellNum ?? 0} 家{' '}
                <b className="down">{money(board.orgSummary.orgSellValue)}</b> · 机构净额{' '}
                <b style={{ color: color(board.orgSummary.orgNetValue) }}>
                  {money(board.orgSummary.orgNetValue)}
                </b>
              </span>
            </div>
          )}

          {board.amountsNote && <p className="coverage">{board.amountsNote}</p>}

          <div className="seat-section">
            <div className="seat-section-head">
              <span className="up">● 买方席位前5</span>
              <small>{board.hasSeatAmounts ? '买入 / 卖出' : '营业部名单'}</small>
            </div>
            {(board.buySeats ?? []).length ? (
              board.buySeats.map((seat: any, idx: number) => {
                const thsMatch = board.orgSummary?.buyDepartments?.[idx];
                const clickableId = thsMatch?.department_id || '';
                return (
                  <div className="seat-row" key={`b-${idx}`}>
                    <div className="seat-name">
                      <span className="seat-idx buy-idx">买{idx + 1}</span>
                      <div>
                        {clickableId && s.connection.hasKey ? (
                          <button
                            className="link seat-dept-btn"
                            title="点击查看该营业部历史战绩（同花顺）"
                            onClick={() => inspectDept(clickableId, seat.deptName)}
                          >
                            {seat.deptName}
                          </button>
                        ) : (
                          <b>{seat.deptName}</b>
                        )}
                        {seat.buyRatio != null && (
                          <small>占总成交 {(seat.buyRatio * 100).toFixed(2)}%</small>
                        )}
                      </div>
                    </div>
                    {board.hasSeatAmounts && (
                      <div className="seat-bars">
                        <div className="seat-bar-line">
                          <div
                            className="seat-bar-fill buy-fill"
                            style={{ width: `${Math.max(4, ((seat.buy || 0) / maxSeatAmt) * 100)}%` }}
                          />
                          <b className="up">{money(seat.buy)}</b>
                        </div>
                        <div className="seat-bar-line">
                          <div
                            className="seat-bar-fill sell-fill"
                            style={{ width: `${Math.max(2, ((seat.sell || 0) / maxSeatAmt) * 100)}%` }}
                          />
                          <b className="down">{money(seat.sell)}</b>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="compact-empty">暂无买方席位记录</div>
            )}
          </div>

          <div className="seat-section">
            <div className="seat-section-head">
              <span className="down">● 卖方席位前5</span>
              <small>{board.hasSeatAmounts ? '卖出 / 买入' : '营业部名单'}</small>
            </div>
            {(board.sellSeats ?? []).length ? (
              board.sellSeats.map((seat: any, idx: number) => {
                const thsMatch = board.orgSummary?.sellDepartments?.[idx];
                const clickableId = thsMatch?.department_id || '';
                return (
                  <div className="seat-row" key={`s-${idx}`}>
                    <div className="seat-name">
                      <span className="seat-idx sell-idx">卖{idx + 1}</span>
                      <div>
                        {clickableId && s.connection.hasKey ? (
                          <button
                            className="link seat-dept-btn"
                            title="点击查看该营业部历史战绩（同花顺）"
                            onClick={() => inspectDept(clickableId, seat.deptName)}
                          >
                            {seat.deptName}
                          </button>
                        ) : (
                          <b>{seat.deptName}</b>
                        )}
                        {seat.sellRatio != null && (
                          <small>占总成交 {(seat.sellRatio * 100).toFixed(2)}%</small>
                        )}
                      </div>
                    </div>
                    {board.hasSeatAmounts && (
                      <div className="seat-bars">
                        <div className="seat-bar-line">
                          <div
                            className="seat-bar-fill sell-fill"
                            style={{ width: `${Math.max(4, ((seat.sell || 0) / maxSeatAmt) * 100)}%` }}
                          />
                          <b className="down">{money(seat.sell)}</b>
                        </div>
                        <div className="seat-bar-line">
                          <div
                            className="seat-bar-fill buy-fill"
                            style={{ width: `${Math.max(2, ((seat.buy || 0) / maxSeatAmt) * 100)}%` }}
                          />
                          <b className="up">{money(seat.buy)}</b>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="compact-empty">暂无卖方席位记录</div>
            )}
          </div>

          {deptBusy && <p className="coverage">正在加载营业部历史战绩…</p>}
          {deptDetail && (
            <div className="dept-popover">
              <div className="desk-title">
                <h4>{deptDetail.deptName} · 历史战绩</h4>
                <button onClick={() => setDeptDetail(null)}>关闭</button>
              </div>
              {deptDetail.classic?.classic_record && (
                <p className="coverage">
                  代表战绩：{deptDetail.classic.classic_record.name}（
                  {deptDetail.classic.classic_record.thscode}）·{' '}
                  {deptDetail.classic.classic_record.board_pattern}
                </p>
              )}
              <div className="dept-history-list">
                {(deptDetail.history?.item ?? []).slice(0, 8).map((h: any, i: number) => (
                  <div key={i} className="dept-history-row">
                    <span>{h.trade_date}</span>
                    <b>{h.name || h.thscode}</b>
                    <span style={{ color: color(h.change_ratio) }}>
                      {h.change_ratio != null ? signed(h.change_ratio * 100) : '—'}
                    </span>
                    <b style={{ color: color(h.net_buy_amount) }}>{money(h.net_buy_amount)}</b>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="coverage">
            数据来源：{data?.source} · {dt(data?.receivedAt)}
          </p>
        </div>
      )}
    </section>
  );
}

function DragonDaily({
  s,
  open,
  date,
}: {
  s: any;
  open: (r: Stock) => void;
  date: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [query, setQuery] = useState(''),
    [range, setRange] = useState('all'),
    [seatTarget, setSeatTarget] = useState<{ thscode: string; name?: string } | null>(null);
  const data = s.review3?.dragonDays?.[date];
  useEffect(() => {
    setError('');
  }, [date]);
  const rows = Array.from(
    new Map(
      (data?.item ?? []).map((r: any) => [
        [r.thscode, r.range_days, r.net_value, r.buy_value, r.sell_value, r.limit_reason].join('|'),
        r,
      ]),
    ).values(),
  ).filter(
    (r: any) =>
      (range === 'all' || String(r.range_days) === range) &&
      `${r.name}${r.thscode}${r.limit_reason}`.includes(query),
  ) as any[];

  return (
    <div className="dragon-daily-layout">
      <section className="dragon-daily" aria-label="单日龙虎榜股票列表">
        <div className="desk-title">
          <h3>{date} · 单日龙虎榜上榜股票</h3>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                const res = await api('dragonDay', { date });
                if (res?.item?.length && !seatTarget) {
                  setSeatTarget({ thscode: res.item[0].thscode, name: res.item[0].name });
                }
              } catch (e: any) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? '获取中…' : '获取所选日龙虎榜'}
          </button>
        </div>
        <div className="v3-controls">
          <input
            aria-label="龙虎榜股票搜索"
            placeholder="名称 / 代码 / 上榜原因"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="龙虎榜记录区间"
            value={range}
            onChange={(e) => setRange(e.target.value)}
          >
            <option value="all">全部上榜区间</option>
            <option value="1">1日榜</option>
            <option value="3">3日榜</option>
          </select>
          <small>点击任意行查看右侧买五/卖五席位明细，点代码看K线/分时。</small>
        </div>
        <ErrorNote error={error} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['交易日 / 证券', '区间', '买额', '卖额', '净买额', '涨跌停原因', '席位'].map(
                  (v) => (
                    <th key={v}>{v}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r: any, i: number) => (
                <tr
                  key={r.thscode + ':' + r.range_days + ':' + i}
                  className={seatTarget?.thscode === r.thscode ? 'row-selected' : ''}
                  onClick={() => setSeatTarget({ thscode: r.thscode, name: r.name })}
                >
                  <td>
                    <button
                      className="link"
                      data-dragon-stock={r.thscode}
                      onClick={(e) => {
                        e.stopPropagation();
                        open({ ...r, reviewDate: date });
                      }}
                    >
                      {r.name || r.thscode}
                      <small>
                        {r.thscode} · {date}
                      </small>
                    </button>
                  </td>
                  <td>{r.range_days ?? '未知'}日</td>
                  <td>{moneyYi(r.buy_value)}</td>
                  <td>{moneyYi(r.sell_value)}</td>
                  <td style={{ color: color(r.net_value) }}>{moneyYi(r.net_value)}</td>
                  <td>{r.limit_reason || '源未提供'}</td>
                  <td>
                    <button
                      data-dragon-seat={r.thscode}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSeatTarget({ thscode: r.thscode, name: r.name });
                      }}
                    >
                      席位
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <div className="compact-empty">
              {data
                ? '所选过滤条件下无上榜记录'
                : '尚未获取所选交易日，请点击获取；也可在右侧直接输入股票代码查询席位明细。'}
            </div>
          )}
        </div>
      </section>
      <DragonSeatsPanel
        s={s}
        stock={seatTarget}
        date={date}
        open={open}
        onLookup={(code) => setSeatTarget({ thscode: code })}
      />
    </div>
  );
}

export function Dragon({
  s,
  open,
  date,
  initialSector,
  hideDaily = false,
}: {
  s: any;
  open: (r: Stock) => void;
  date: string;
  initialSector?: Stock | null;
  hideDaily?: boolean;
}) {
  const [start, setStart] = useState(day(Date.parse(date + 'T12:00:00+08:00') - 28 * 86400000)),
    [end, setEnd] = useState(date),
    [data, setData] = useState<any>(null),
    [selected, setSelected] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [tag, setTag] = useState('industry'),
    [catalog, setCatalog] = useState<any[]>([]),
    [sectorSearch, setSectorSearch] = useState(''),
    [code, setCode] = useState('');

  async function run(name: string, p: any) {
    setBusy(true);
    setError('');
    try {
      await api(name, p);
      setData(await api('dragonData'));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let live = true;
    api('dragonData').then((r) => live && setData(r));
    return () => {
      live = false;
    };
  }, [s.review3?.dragonDays, s.review3?.memberships]);

  useEffect(() => {
    setEnd(date);
    setStart(day(Date.parse(date + 'T12:00:00+08:00') - 28 * 86400000));
  }, [date]);

  useEffect(() => {
    if (initialSector) {
      setSelected(initialSector.thscode);
      run('dragonMembership', {
        thscode: initialSector.thscode,
        tag:
          initialSector.tag ||
          (String(initialSector.thscode).startsWith('881') ? 'industry' : 'cn_concept'),
      });
    }
  }, [initialSector?.thscode]);

  // Combine loaded catalog with any already-fetched sectors of the same tag so searching works immediately
  const combinedCatalog = useMemo(() => {
    const map = new Map<string, any>();
    for (const v of s.sectors?.[tag]?.item ?? []) map.set(v.thscode, v);
    for (const v of catalog) map.set(v.thscode, v);
    return [...map.values()];
  }, [catalog, s.sectors, tag]);

  const filteredCatalog = useMemo(() => {
    const q = sectorSearch.trim().toLowerCase();
    if (!q) return combinedCatalog;
    return combinedCatalog.filter((v: any) =>
      `${v.name || ''}${v.thscode || ''}`.toLowerCase().includes(q),
    );
  }, [combinedCatalog, sectorSearch]);

  useEffect(() => {
    if (!filteredCatalog.length) {
      if (sectorSearch.trim()) setCode('');
      return;
    }
    if (!filteredCatalog.some((v: any) => v.thscode === code)) {
      setCode(filteredCatalog[0].thscode);
    }
  }, [filteredCatalog, sectorSearch]);

  const chosen = data?.item.find((v: any) => v.thscode === selected) ?? data?.item[0];
  const max = Math.max(
    1,
    ...(data?.item ?? []).flatMap((r: any) => r.points.map((p: any) => Math.abs(p.net))),
  );
  const count = data?.dates.length ?? 0;

  return (
    <section className="dragon-v3" aria-label="龙虎榜独立页面">
      {!hideDaily && <DragonDaily s={s} open={open} date={date} />}
      <div className="v3-heading">
        <small>DRAGON &amp; TIGER / SECTOR FLOW</small>
        <h2>龙虎榜 · 区间总流入板块对比</h2>
        <p>基于公开龙虎榜 1 日榜实数与所选板块当前成分交集。支持按名称或代码搜索板块加入对比。</p>
      </div>
      <div className="v3-controls">
        <input
          aria-label="龙虎榜开始日期"
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        <input
          aria-label="龙虎榜结束日期"
          type="date"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
        <button disabled={busy} onClick={() => run('dragon', { start, end })}>
          {busy ? '逐交易日获取中…' : '获取龙虎榜区间'}
        </button>
        <select
          aria-label="龙虎榜板块类型"
          value={tag}
          onChange={(e) => {
            setTag(e.target.value);
            setCatalog([]);
            setSectorSearch('');
            setCode('');
          }}
        >
          <option value="industry">行业</option>
          <option value="cn_concept">概念</option>
        </select>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              const d = await api('catalog', { tag });
              setCatalog(d.item);
              setCode(d.item[0]?.thscode || '');
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          加载板块目录
        </button>
        <input
          aria-label="搜索龙虎榜板块"
          placeholder="搜索板块名称 / 代码"
          value={sectorSearch}
          onChange={(e) => setSectorSearch(e.target.value)}
        />
        <select
          aria-label="龙虎榜比较板块"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        >
          <option value="">
            {filteredCatalog.length
              ? `匹配 ${filteredCatalog.length} 个板块`
              : combinedCatalog.length
                ? '无匹配板块'
                : '请先加载板块目录'}
          </option>
          {filteredCatalog.map((v: any) => (
            <option key={v.thscode} value={v.thscode}>
              {v.name} ({v.thscode})
            </option>
          ))}
        </select>
        <button disabled={busy || !code} onClick={() => run('dragonMembership', { thscode: code, tag })}>
          加入比较
        </button>
      </div>
      {sectorSearch.trim() && filteredCatalog.length > 0 && (
        <div className="v3-controls quick-sector-hits" aria-label="板块搜索快捷加入">
          <small>快捷加入（{filteredCatalog.length} 个匹配）：</small>
          {filteredCatalog.slice(0, 18).map((v: any) => (
            <button
              key={v.thscode}
              disabled={busy}
              onClick={() => run('dragonMembership', { thscode: v.thscode, tag })}
            >
              ＋ {v.name}
            </button>
          ))}
        </div>
      )}
      <ErrorNote error={error} />
      <div className="v3-controls">
        {(s.review3?.memberships ?? []).map((m: any) => (
          <button key={m.thscode} onClick={() => run('dragonRemove', { thscode: m.thscode })}>
            {m.name} × <small>{m.item.length} 成分</small>
          </button>
        ))}
      </div>
      <div className="v3-metrics">
        <div>
          <small>已获取 / 应有交易日</small>
          <strong>
            {count} / {data?.expected ?? 0}
          </strong>
          <span>{data?.complete ? '日期覆盖完整' : '日期覆盖不完整 / 未查询'}</span>
        </div>
        <div>
          <small>排除多日榜</small>
          <strong>{data?.excluded.multiDay ?? 0}</strong>
          <span>不跨期重复累计</span>
        </div>
        <div>
          <small>去重 / 冲突剔除</small>
          <strong>
            {data?.excluded.duplicate ?? 0} / {data?.excluded.conflict ?? 0}
          </strong>
          <span>按交易日 + 股票唯一</span>
        </div>
        <div>
          <small>所选板块净额</small>
          <strong style={{ color: color(chosen?.net) }}>{moneyYi(chosen?.net)}</strong>
          <span>{chosen?.name ?? '请加入板块'}</span>
        </div>
      </div>
      <p className="coverage">
        {data?.source}。缺失金额 {data?.excluded.missing ?? 0}；未落入所选成分{' '}
        {data?.excluded.unclassified ?? 0}。成分获取时间 {dt(chosen?.membershipAt)}
        ；当前成分回看存在存续偏差，板块间股票可能重叠。已获取空榜日贡献记0，缺失交易日不填0、不连线。
      </p>
      {data?.query?.errors?.map((v: any) => (
        <p className="detail-error" key={v.date}>
          {v.date}：{v.message}
        </p>
      ))}
      <div className="dragon-grid">
        <div className="flow-chart">
          <h3>交易日累计龙虎榜净买额 · 亿元</h3>
          {count && data.item.length ? (
            <svg viewBox="0 0 900 450" aria-label="龙虎榜板块累计净买额曲线">
              <line x1="60" x2="730" y1="220" y2="220" stroke="#40516b" />
              {[-1, -0.5, 0, 0.5, 1].map((v) => (
                <g key={v}>
                  <line x1="60" x2="730" y1={220 - v * 170} y2={220 - v * 170} stroke="#1b2a3d" />
                  <text x="4" y={224 - v * 170} fill="#8393a8">
                    {((v * max) / 1e8).toFixed(2)}
                  </text>
                </g>
              ))}
              {data.item.map((r: any, i: number) => {
                const colors = [
                  '#fd8194',
                  '#e9b76f',
                  '#82b8ff',
                  '#8ddebf',
                  '#b8a1f6',
                  '#60c8db',
                  '#d9d373',
                  '#d59dab',
                ];
                const points = r.points.map((p: any) => ({
                  x: 60 + (data.query.dates.indexOf(p.date) * 660) / Math.max(1, data.expected - 1),
                  y: 220 - (p.net / max) * 170,
                  date: p.date,
                }));
                return (
                  <g
                    key={r.thscode}
                    onClick={() => setSelected(r.thscode)}
                    style={{
                      cursor: 'pointer',
                      opacity: !chosen || chosen.thscode === r.thscode ? 1 : 0.38,
                    }}
                  >
                    {points.map((p: any, j: number) => {
                      const previous = points[j - 1],
                        expected = data.query.dates;
                      const contiguous =
                        previous && expected.indexOf(p.date) === expected.indexOf(previous.date) + 1;
                      return (
                        <g key={p.date}>
                          {contiguous && (
                            <line
                              x1={previous.x}
                              y1={previous.y}
                              x2={p.x}
                              y2={p.y}
                              stroke={colors[i % 8]}
                              strokeWidth={chosen?.thscode === r.thscode ? 3 : 1.5}
                            />
                          )}
                          <circle cx={p.x} cy={p.y} r={3} fill={colors[i % 8]}>
                            <title>
                              {r.name} {p.date} 累计 {moneyYi(r.points[j].net)}
                            </title>
                          </circle>
                        </g>
                      );
                    })}
                    <text x="738" y={points.at(-1)?.y ?? 220} fill={colors[i % 8]} fontSize="12">
                      {r.name} {moneyYi(r.net)}
                    </text>
                  </g>
                );
              })}
              <text x="60" y="430" fill="#8393a8">
                {data.dates[0]}
              </text>
              <text x="610" y="430" fill="#8393a8">
                {data.dates.at(-1)}
              </text>
            </svg>
          ) : (
            <div className="compact-empty">选择板块并获取日期区间后显示真实数据</div>
          )}
        </div>
        <div className="flow-rank">
          <h3>区间净额排名 · 点击联动</h3>
          <div className="flow-rank-scroll">
            {data?.item.map((r: any, i: number) => (
              <button
                key={r.thscode}
                className={chosen?.thscode === r.thscode ? 'selected' : ''}
                onClick={() => setSelected(r.thscode)}
              >
                <span>
                  {i + 1} {r.name}
                </span>
                <b style={{ color: color(r.net) }}>{moneyYi(r.net)}</b>
              </button>
            ))}
            <h3>{chosen?.name || '所选板块'} · 个股贡献</h3>
            {chosen?.stocks.map((r: any) => (
              <button key={r.thscode} onClick={() => open(r)}>
                <span>
                  {r.name}
                  <small>{r.thscode}</small>
                </span>
                <b style={{ color: color(r.net) }}>{moneyYi(r.net)}</b>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function recalcNextRule(rule: any, currClose: number, currIndexClose: number, nextIdxPct: number, dailyLimitPct: number) {
  if (!rule?.nextWindows?.length || !(currClose > 0) || !(currIndexClose > 0)) {
    return rule?.tightestNext ?? null;
  }
  const T = rule.thresholdPct / 100;
  const assumedIdx = currIndexClose * (1 + nextIdxPct / 100);
  let best: any = null;
  for (const w of rule.nextWindows) {
    const idxRet = assumedIdx / w.baseIndexClose - 1;
    const rawPrice = w.baseStockClose * (1 + T + idxRet);
    const triggerPrice = Math.ceil(rawPrice * 100 - 1e-9) / 100;
    const triggerGainPct = (triggerPrice / currClose - 1) * 100;
    const item = {
      ...w,
      nextIndexRetPct: idxRet * 100,
      nextTriggerPrice: triggerPrice,
      nextTriggerGainPct: triggerGainPct,
      withinLimit: triggerGainPct <= dailyLimitPct + 0.05,
    };
    if (!best || item.nextTriggerPrice < best.nextTriggerPrice) best = item;
  }
  return best;
}

function DeviationDetailCard({
  row,
  open,
  onClose,
}: {
  row: any;
  open: (r: Stock) => void;
  onClose: () => void;
}) {
  const [simIdxPct, setSimIdxPct] = useState(0);
  const rules = [row.rule10, row.rule30, row.ruleNormal].filter(Boolean);

  return (
    <section className="dev-detail-card" aria-label="个股异动触发测算详情">
      <div className="desk-title">
        <h3>
          {row.name} ({row.thscode}) · 异动触发测算
          <small>
            {' '}
            {row.boardLabel}（涨停±{row.dailyLimitPct}%）· 基准 {row.benchmarkName} ({row.benchmarkCode})
          </small>
        </h3>
        <div className="row">
          <button onClick={() => open({ thscode: row.thscode, name: row.name, reviewDate: row.tradeDate })}>
            查看K线/分时 ↗
          </button>
          <button onClick={onClose}>收起</button>
        </div>
      </div>

      <div className="dev-sim-bar">
        <span>
          基准交易日 <b>{row.tradeDate}</b> · 收盘 <b>{row.close?.toFixed(2)}</b> (
          <b style={{ color: color(row.todayPct) }}>{signed(row.todayPct)}</b>) · 指数同期当日{' '}
          <b style={{ color: color(row.indexTodayPct) }}>{signed(row.indexTodayPct)}</b>
        </span>
        <label className="dev-sim-control">
          次日指数假设涨跌幅：
          <input
            aria-label="假设次日基准指数涨跌幅"
            type="range"
            min="-3"
            max="3"
            step="0.5"
            value={simIdxPct}
            onChange={(e) => setSimIdxPct(Number(e.target.value))}
          />
          <b style={{ color: color(simIdxPct) }}>{signed(simIdxPct)}</b>
          {simIdxPct !== 0 && (
            <button type="button" onClick={() => setSimIdxPct(0)}>
              归零
            </button>
          )}
        </label>
      </div>

      <div className="dev-rules-grid">
        {rules.map((rule: any) => {
          const nextCalc = recalcNextRule(
            rule,
            row.close,
            row.indexClose,
            simIdxPct,
            row.dailyLimitPct,
          );
          return (
            <div key={rule.id} className="dev-rule-box">
              <div className="dev-rule-title">
                <b>{rule.label}</b>
                {rule.bestDev?.triggered ? (
                  <span className="badge-danger">当日已触发</span>
                ) : nextCalc?.withinLimit ? (
                  <span className="badge-warn">次日涨停内可触发</span>
                ) : (
                  <span className="badge-safe">次日安全</span>
                )}
              </div>
              <div className="dev-rule-metrics">
                <div>
                  <small>当前最大偏离值</small>
                  <strong style={{ color: color(rule.bestDev?.devPct) }}>
                    {signed(rule.bestDev?.devPct)}
                  </strong>
                  <span>
                    {rule.bestDev?.days}日窗口（起点 {rule.bestDev?.baseDate} 收{' '}
                    {rule.bestDev?.baseStockClose?.toFixed(2)}）
                  </span>
                </div>
                <div>
                  <small>当日触发异动空间</small>
                  <strong className={rule.bestDev?.triggered ? 'up' : ''}>
                    {rule.bestDev?.triggered ? '已触发' : `${rule.tightestToday?.todaySpacePct.toFixed(2)}%`}
                  </strong>
                  <span>
                    触发价 {rule.tightestToday?.triggerPrice?.toFixed(2)} 元（相对昨收{' '}
                    {signed(rule.tightestToday?.todayTotalGainPct)}）
                  </span>
                </div>
                <div>
                  <small>次日触发所需涨幅（指数{signed(simIdxPct)}）</small>
                  <strong className={nextCalc?.withinLimit ? 'up' : ''}>
                    {nextCalc ? signed(nextCalc.nextTriggerGainPct) : '—'}
                  </strong>
                  <span>
                    次日触发价 {nextCalc?.nextTriggerPrice?.toFixed(2)} 元（{nextCalc?.windowDays}
                    日窗，起点 {nextCalc?.baseDate}）
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="coverage">
        口径说明：偏离值 = 个股区间累计涨幅 − 对应交易所基准指数同期涨幅；触发价按 A 股最小变动单位 0.01 元向上取整。
        {row.meta?.dataSource ? ` · 数据源：${row.meta.dataSource}` : ''}
      </p>
    </section>
  );
}

function Anomalies({
  s,
  date,
  open,
}: {
  s: any;
  date: string;
  open: (r: Stock) => void;
}) {
  const [subTab, setSubTab] = useState<'hot' | 'severe' | 'watch' | 'feed'>('hot'),
    [singleQuery, setSingleQuery] = useState(''),
    [code, setCode] = useState(''),
    [from, setFrom] = useState('00:00'),
    [to, setTo] = useState('23:59'),
    [scanLimit, setScanLimit] = useState(30),
    [sortBy, setSortBy] = useState<'dev' | 'todaySpace' | 'nextGain'>('dev'),
    [filterText, setFilterText] = useState(''),
    [selectedRow, setSelectedRow] = useState<any>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [calcBusy, setCalcBusy] = useState(false),
    [poll, setPoll] = useState(false);

  const key = date + ':' + code,
    data = s.review3?.anomalies?.[key];
  const devData = s.review3?.deviations?.[date];

  const request = async (more = false) => {
    setBusy(true);
    setError('');
    try {
      await api('anomalies', { date, thscode: code || undefined, seq: more ? data?.flash?.seq : undefined });
    } catch (e: any) {
      setError(e.message);
      setPoll(false);
    } finally {
      setBusy(false);
    }
  };

  const runDeviationScan = async () => {
    setCalcBusy(true);
    setError('');
    try {
      await api('deviationCalc', { date, limit: scanLimit, refreshCandidates: true });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setCalcBusy(false);
    }
  };

  const runSingleCalc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleQuery.trim()) return;
    setCalcBusy(true);
    setError('');
    try {
      const res = await api('deviationCalc', { date, singleCode: singleQuery.trim() });
      if (res?.insufficient) setError(res.error || '数据不足');
      else setSelectedRow(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setCalcBusy(false);
    }
  };

  useEffect(() => {
    if (!poll) return;
    const t = setInterval(() => {
      if (!busy) request();
    }, 60000);
    return () => clearInterval(t);
  }, [poll, date, code, busy]);

  const inTime = (t: number) => {
    if (day(t) !== date) return false;
    const hh = new Date(t).toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
    });
    return hh >= from && hh <= to;
  };

  const allMonitor = (data?.monitor?.item ?? []).filter(
    (r: any) =>
      day(r.start_date_ms) <= date &&
      (!r.end_date_ms || day(r.end_date_ms) >= date) &&
      (!code || r.thscode === code),
  );
  const severeMonitor = allMonitor.filter((r: any) => [1, 2].includes(r.monitor_type) || String(r.monitor_label || '').includes('严重异动'));
  const focusMonitor = allMonitor.filter((r: any) => !severeMonitor.includes(r));

  const devRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = (devData?.item ?? []).filter(
      (r: any) =>
        !q || `${r.name}${r.thscode}${r.concept || ''}${r.boardTag || ''}`.toLowerCase().includes(q),
    );
    return [...list].sort((a: any, b: any) => {
      if (sortBy === 'todaySpace') return (a.todaySpacePct ?? 999) - (b.todaySpacePct ?? 999);
      if (sortBy === 'nextGain') return (a.nextTriggerGainPct ?? 999) - (b.nextTriggerGainPct ?? 999);
      return (b.maxDevPct ?? -999) - (a.maxDevPct ?? -999);
    });
  }, [devData, filterText, sortBy]);

  const triggeredSevereRows = useMemo(
    () => (devData?.item ?? []).filter((r: any) => r.todayTriggered),
    [devData],
  );

  return (
    <section className="anomaly-v4" aria-label="异动提醒独立页面">
      <div className="v3-heading anomaly-header">
        <div>
          <small>ANOMALY / DEVIATION &amp; TRIGGER MONITOR</small>
          <h2>异动提醒 · 偏离值与触发空间测算</h2>
          <p>
            实时测算个股 10日100% / 30日200% / 3日异动偏离值、当日触发异动空间及次日触发异动所需涨幅。
          </p>
        </div>
        <div className="anomaly-switches">
          <label>
            <input
              type="checkbox"
              aria-label="异动桌面提醒开关"
              checked={s.review3?.reminders ?? false}
              onChange={(e) =>
                api('anomalyToggle', { enabled: e.target.checked }).catch((e: any) =>
                  setError(e.message),
                )
              }
            />
            新增预警通知
          </label>
          <label>
            <input
              type="checkbox"
              aria-label="异动自动刷新"
              checked={poll}
              disabled={date !== today()}
              onChange={(e) => setPoll(e.target.checked)}
            />
            每60秒刷新
          </label>
        </div>
      </div>

      {/* Single-stock instant trigger calculator */}
      <form className="v3-controls single-dev-form" onSubmit={runSingleCalc}>
        <b>单股异动测算</b>
        <input
          aria-label="单股异动代码查询"
          placeholder="输入6位代码或名称，如 000721 / 002467"
          value={singleQuery}
          onChange={(e) => setSingleQuery(e.target.value)}
        />
        <button type="submit" className="primary" disabled={calcBusy || !singleQuery.trim()}>
          {calcBusy ? '测算中…' : '测算触发涨幅与次日空间'}
        </button>
        <small>直接查看任意个股今日涨多少触发异动、次日涨多少触发严重异动</small>
      </form>

      <div className="v3-controls anomaly-tabs-bar">
        <div className="segmented" role="tablist" aria-label="异动提醒分类">
          {[
            ['severe', `严重异动 (${severeMonitor.length + triggeredSevereRows.length})`],
            ['hot', `热门股偏离值 (${devRows.length})`],
            ['watch', `重点监控 (${focusMonitor.length})`],
            ['feed', '异动解读与快讯'],
          ].map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={subTab === k}
              data-anomaly-tab={k}
              className={subTab === k ? 'selected' : ''}
              onClick={() => setSubTab(k as any)}
            >
              {label}
            </button>
          ))}
        </div>
        <button disabled={calcBusy} className="primary" onClick={runDeviationScan}>
          {calcBusy ? '批量测算中…' : '测算热门股偏离值'}
        </button>
        <button disabled={busy} onClick={() => request()}>
          {busy ? '获取中…' : '获取异动记录'}
        </button>
      </div>

      <ErrorNote error={error} />
      {selectedRow && (
        <DeviationDetailCard
          row={selectedRow}
          open={open}
          onClose={() => setSelectedRow(null)}
        />
      )}

      {subTab === 'hot' && (
        <section className="news-panel" aria-label="热门股偏离值榜">
          <div className="v3-controls">
            <input
              aria-label="筛选偏离值个股"
              placeholder="筛选股票 / 代码 / 概念"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
            <select
              aria-label="偏离值排序方式"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
            >
              <option value="dev">按涨幅偏离值降序 ↓</option>
              <option value="todaySpace">按当日触发空间升序 ↑</option>
              <option value="nextGain">按次日触发涨幅升序 ↑</option>
            </select>
            <select
              aria-label="热门股扫描上限"
              value={scanLimit}
              onChange={(e) => setScanLimit(+e.target.value)}
            >
              <option value={20}>测算前 20 只</option>
              <option value={30}>测算前 30 只</option>
              <option value={50}>测算前 50 只</option>
            </select>
            <small>
              候选池来自涨停/炸板/热股/飙升/自选与监控标的 · 覆盖 {devData?.covered ?? 0}/
              {devData?.totalCandidates ?? 0}
            </small>
          </div>
          {devData?.errors?.length > 0 && (
            <p className="coverage">部分提示：{devData.errors.slice(0, 3).join('；')}</p>
          )}
          <div className="table-wrap dev-table-wrap">
            <table className="dev-table">
              <thead>
                <tr>
                  <th>股票名称</th>
                  <th>涨幅 / 连板</th>
                  <th>涨幅偏离值</th>
                  <th>当日触发异动空间</th>
                  <th>次日触发异动所需涨幅</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {devRows.length ? (
                  devRows.map((r: any) => (
                    <tr
                      key={r.thscode}
                      data-dev-stock={r.thscode}
                      className={selectedRow?.thscode === r.thscode ? 'row-selected' : ''}
                      onClick={() => setSelectedRow(r)}
                    >
                      <td>
                        <div className="dev-stock-cell">
                          <b>{r.name}</b>
                          <div className="dev-stock-sub">
                            <span className="mono">{r.thscode.slice(0, 6)}</span>
                            {r.concept && <em className="dev-concept-tag">{r.concept}</em>}
                            <small>{r.boardLabel}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <b className="dev-num" style={{ color: color(r.todayPct) }}>
                          {signed(r.todayPct)}
                        </b>
                        {r.boardTag && <small className="dev-board-tag">{r.boardTag}</small>}
                      </td>
                      <td>
                        <b className="dev-num" style={{ color: color(r.maxDevPct) }}>
                          {r.maxDevPct.toFixed(2)}%
                        </b>
                        <small>{r.maxDevDays}日</small>
                      </td>
                      <td>
                        {r.todayTriggered ? (
                          <span className="badge-danger">已触发严重异动</span>
                        ) : (
                          <>
                            <b className="dev-num">{r.todaySpacePct.toFixed(2)}%</b>
                            <small>
                              {r.todayRuleLabel} · 价 {r.todayTriggerPrice?.toFixed(2)}
                            </small>
                          </>
                        )}
                      </td>
                      <td>
                        <div className="dev-next-cell">
                          <b className={`dev-num ${r.nextWithinLimit ? 'up' : ''}`}>
                            {signed(r.nextTriggerGainPct)}
                          </b>
                          {r.nextWithinLimit && <span className="badge-warn">次日可触发</span>}
                        </div>
                        <small>
                          {r.nextRuleLabel} · 价 {r.nextTriggerPrice?.toFixed(2)}（{r.nextWindowDays}日窗）
                        </small>
                      </td>
                      <td>
                        <div className="row">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRow(r);
                            }}
                          >
                            详情
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              open({ thscode: r.thscode, name: r.name, reviewDate: r.tradeDate });
                            }}
                          >
                            K线
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className="compact-empty">
                        尚未测算 {date} 的热门股偏离值 · 点击上方「测算热门股偏离值」或在顶部输入任意个股代码即时测算
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="coverage">
            {devData?.source || '按沪深北交易所《交易规则》：10日偏离值100% / 30日偏离值200%'} · 点击任意行展开次日指数情景试算与 3日/10日/30日完整规则
          </p>
        </section>
      )}

      {subTab === 'severe' && (
        <section className="news-panel" aria-label="严重异动列表">
          <div className="desk-title">
            <h3>严重异动监控记录（交易所公告 + 偏离值触发）</h3>
            <small>{date} · 监控区间交集</small>
          </div>
          {severeMonitor.length > 0 &&
            severeMonitor.map((r: any) => (
              <div className="monitor-record-row" key={[r.thscode, r.start_date_ms, r.monitor_type].join(':')}>
                <div>
                  <b>
                    {r.name || r.thscode || '标的缺失'} ·{' '}
                    <span className="badge-danger">{r.monitor_label || '严重异动'}</span>
                  </b>
                  <small>
                    {r.thscode} · 监控区间：{dt(r.start_date_ms)} →{' '}
                    {r.end_date_ms ? dt(r.end_date_ms) : '仍在监控 / 未提供结束日'}
                  </small>
                </div>
                {r.thscode && (
                  <div className="row">
                    <button
                      onClick={async () => {
                        setCalcBusy(true);
                        try {
                          setSelectedRow(await api('deviationCalc', { date, singleCode: r.thscode }));
                        } catch (e: any) {
                          setError(e.message);
                        } finally {
                          setCalcBusy(false);
                        }
                      }}
                    >
                      测算异动
                    </button>
                    <button onClick={() => open(r)}>K线</button>
                  </div>
                )}
              </div>
            ))}
          {triggeredSevereRows.length > 0 && (
            <>
              <p className="coverage">本地偏离值测算已触及严重异动阈值（{triggeredSevereRows.length} 只）：</p>
              {triggeredSevereRows.map((r: any) => (
                <button
                  className="monitor-record"
                  key={'trig-' + r.thscode}
                  onClick={() => setSelectedRow(r)}
                >
                  <b>
                    {r.name} ({r.thscode}) · 偏离值 {r.maxDevPct.toFixed(2)}% ({r.maxDevDays}日)
                  </b>
                  <small>
                    当日涨幅 {signed(r.todayPct)} · 次日触发所需涨幅 {signed(r.nextTriggerGainPct)}
                  </small>
                </button>
              ))}
            </>
          )}
          {!severeMonitor.length && !triggeredSevereRows.length && (
            <div className="compact-empty">
              所选日期暂无严重异动监控记录 · 请点击「获取异动记录」或「测算热门股偏离值」
            </div>
          )}
        </section>
      )}

      {subTab === 'watch' && (
        <section className="news-panel" aria-label="重点监控列表">
          <div className="desk-title">
            <h3>交易所重点监控标的</h3>
            <small>{data?.monitor?.complete ? '分页完整' : '未获取或分页不完整'}</small>
          </div>
          {focusMonitor.length ? (
            focusMonitor.map((r: any) => (
              <div className="monitor-record-row" key={[r.thscode, r.start_date_ms, r.monitor_type].join(':')}>
                <div>
                  <b>
                    {r.name || r.thscode || '标的缺失'} ·{' '}
                    <span className="badge-warn">{r.monitor_label || '重点监控'}</span>
                  </b>
                  <small>
                    {r.thscode} · 监控区间：{dt(r.start_date_ms)} →{' '}
                    {r.end_date_ms ? dt(r.end_date_ms) : '仍在监控 / 未提供结束日'}
                  </small>
                </div>
                {r.thscode && (
                  <div className="row">
                    <button
                      onClick={async () => {
                        setCalcBusy(true);
                        try {
                          setSelectedRow(await api('deviationCalc', { date, singleCode: r.thscode }));
                        } catch (e: any) {
                          setError(e.message);
                        } finally {
                          setCalcBusy(false);
                        }
                      }}
                    >
                      测算异动
                    </button>
                    <button onClick={() => open(r)}>K线</button>
                  </div>
                )}
              </div>
            ))
          ) : (
            <div className="compact-empty">所选日期暂无重点监控记录 · 点击「获取异动记录」刷新</div>
          )}
        </section>
      )}

      {subTab === 'feed' && (
        <>
          <div className="v3-controls">
            <input
              aria-label="异动个股代码"
              placeholder="完整代码，可留空查全市场"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            <input
              aria-label="异动开始时间"
              type="time"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <input
              aria-label="异动结束时间"
              type="time"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
            <button disabled={busy || !data?.flash?.seq} onClick={() => request(true)}>
              更早异动快讯
            </button>
          </div>
          {data?.errors?.map((v: string) => (
            <ErrorNote key={v} error={v} />
          ))}
          <div className="anomaly-grid">
            <section className="news-panel">
              <h3>公开日期范围异动解读</h3>
              <div className="anomaly-feed-scroll">
                {data?.analysis?.was_truncated && (
                  <p className="detail-error">服务端结果截断，非完整覆盖</p>
                )}
                {(data?.analysis?.item ?? [])
                  .filter((r: any) => inTime(r.create_time))
                  .map((r: any) => (
                    <article className="analysis-record" key={r.analysis_id}>
                      <time>{dt(r.create_time)}</time>
                      <b>{r.tag_name || r.anomaly_type || '异动解读'}</b>
                      <p>{r.analysis_content || '源未提供解读正文'}</p>
                    </article>
                  ))}
                {!(data?.analysis?.item ?? []).some((r: any) => inTime(r.create_time)) && (
                  <div className="compact-empty">所选日期时间暂无解读</div>
                )}
              </div>
            </section>
            <section className="news-panel">
              <h3>异动快讯 · 公开栏目 21111</h3>
              <div className="anomaly-feed-scroll">
                {(data?.flash?.item ?? [])
                  .filter((r: any) => inTime(r.create_time_ms))
                  .map((r: any) => (
                    <article className="analysis-record" key={r.id}>
                      <time>{dt(r.create_time_ms)}</time>
                      <b>{r.title}</b>
                      <p>{r.summary}</p>
                    </article>
                  ))}
                {!(data?.flash?.item ?? []).some((r: any) => inTime(r.create_time_ms)) && (
                  <div className="compact-empty">已加载快讯中无该日期时间记录，可加载更早内容</div>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </section>
  );
}

export function ReviewWorkspace({
  s,
  open,
  date,
  onDate,
  children,
}: {
  s: any;
  open: (r: Stock) => void;
  date: string;
  onDate: (d: string) => void;
  children: React.ReactNode;
}) {
  const [page, setPage] = useState('overview'),
    [code, setCode] = useState('');
  return (
    <div className="review-v3">
      <div className="review-navigation">
        <div>
          <small>REVIEW STUDIO</small>
          <h2>独立复盘</h2>
        </div>
        <input
          aria-label="独立复盘日期"
          type="date"
          value={date}
          onChange={(e) => onDate(e.target.value)}
        />
        <div className="segmented">
          {[
            ['overview', '情绪与天梯'],
            ['dragon', '龙虎榜'],
            ['anomaly', '异动提醒'],
            ['news', '资讯时间线'],
          ].map(([k, v]) => (
            <button
              key={k}
              data-review-page={k}
              className={page === k ? 'selected' : ''}
              onClick={() => setPage(k)}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      {page === 'overview' ? (
        children
      ) : page === 'dragon' ? (
        <Dragon s={s} open={open} date={date} />
      ) : page === 'anomaly' ? (
        <Anomalies s={s} date={date} open={open} />
      ) : (
        <>
          <div className="v3-controls">
            <input
              aria-label="资讯关联个股"
              placeholder="完整股票代码，留空查市场"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            <button
              disabled={!/^\d{6}\.(SH|SZ|BJ)$/.test(code)}
              onClick={() => open({ thscode: code })}
            >
              查看个股行情
            </button>
          </div>
          <NewsTimeline
            key={code}
            s={s}
            code={/^\d{6}\.(SH|SZ|BJ)$/.test(code) ? code : ''}
            date={date}
            open={open}
          />
        </>
      )}
    </div>
  );
}
