import React, { useEffect, useRef, useState } from 'react';
import { KLineChart } from './components/KLineChart';
import { latestTradingDayKLines } from './lib/kline';
import { MinuteReplay, SectorHeat, SectorCandles, Dragon } from './ReviewV3';

export type Stock = { thscode: string; name?: string; [key: string]: any };
type Open = (stock: Stock, list?: Stock[]) => void;

const num = (x: any, d = 2) =>
  typeof x === 'number' && Number.isFinite(x)
    ? x.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })
    : '—';
const stamp = (x: any) =>
  Number.isFinite(x)
    ? new Date(x).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    : '暂无时间';
const cls = (x: any) => (typeof x === 'number' ? (x > 0 ? 'up' : x < 0 ? 'down' : 'flat') : 'flat');
const pct = (x: any) =>
  typeof x === 'number' && Number.isFinite(x) ? `${x > 0 ? '+' : ''}${num(x)}%` : '—';
const amount = (x: any) =>
  typeof x !== 'number'
    ? '—'
    : x >= 1e8
      ? num(x / 1e8) + '亿'
      : x >= 1e4
        ? num(x / 1e4) + '万'
        : num(x, 0);
const line = (b: any) => ({
  time: new Date(b.date_ms).toISOString(),
  open: b.open_price,
  high: b.high_price,
  low: b.low_price,
  close: b.close_price,
  volume: b.volume ?? 0,
  amount: b.turnover ?? 0,
  previous_close: b.previous_close,
});

export function StockList({
  rows,
  s,
  open,
  selected,
  heat = false,
  label,
}: {
  rows: Stock[];
  s: any;
  open: Open;
  selected: string;
  heat?: boolean;
  label: string;
}) {
  return (
    <div
      className="stock-scroll"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !rows.length) return;
        e.preventDefault();
        const i = rows.findIndex((x) => x.thscode === selected);
        open(rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))], rows);
      }}
    >
      <div className={`stock-columns ${heat ? 'heat-columns' : ''}`}>
        <span>证券</span>
        <span>{heat ? '热度' : '最新价'}</span>
        <span>{heat ? '排名变化' : '涨跌幅'}</span>
      </div>
      {rows.length ? (
        rows.map((r, i) => {
          const q = s.quotes[r.thscode];
          return (
            <button
              key={r.thscode}
              className={`stock-item ${heat ? 'heat-columns' : ''} ${selected === r.thscode ? 'selected' : ''}`}
              data-stock={r.thscode}
              onClick={() => open(r, rows)}
            >
              <span className="stock-name">
                {heat && <i>{r.rank ?? i + 1}</i>}
                <span>
                  <b>{r.name || r.thscode}</b>
                  <small>{r.thscode}</small>
                </span>
              </span>
              {heat ? (
                <>
                  <span className="heat-value">{typeof r.heat === 'string' ? r.heat : '—'}</span>
                  <span className="rank-change">
                    {typeof r.rank_change === 'number'
                      ? `${r.rank_change > 0 ? '↑' : r.rank_change < 0 ? '↓' : '→'} ${Math.abs(r.rank_change)}`
                      : '未知'}
                  </span>
                </>
              ) : (
                <>
                  <span className={cls(q?.price_change_ratio_pct)}>{num(q?.last_price)}</span>
                  <span className={cls(q?.price_change_ratio_pct)}>
                    {pct(q?.price_change_ratio_pct)}
                  </span>
                </>
              )}
            </button>
          );
        })
      ) : (
        <div className="compact-empty">暂无记录</div>
      )}
    </div>
  );
}

export function StockDetail({
  s,
  stock,
  close,
  open,
}: {
  s: any;
  stock: Stock;
  close?: () => void;
  open: Open;
}) {
  const [period, setPeriod] = useState('daily');
  const [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const [minutes, setMinutes] = useState<any>({ code: '', bars: [], gaps: [] });
  const [busy, setBusy] = useState(false);
  const [start, setStart] = useState(''),
    [end, setEnd] = useState('');
  const code = stock.thscode;
  const h = s.history[code],
    q = s.quotes[code];

  useEffect(() => {
    setStart(h?.start || new Date(Date.now() - 366 * 86400000).toISOString().slice(0, 10));
    setEnd(h?.end || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' }));
  }, [code, h?.start, h?.end]);

  useEffect(() => {
    let live = true;
    setError('');
    setLoading(false);
    window.terminal.call('focus', { thscode: code }).catch((e) => live && setError(e.message));
    if (s.connection.hasKey && stock.requested !== false) {
      setLoading(true);
      window.terminal
        .call('detail', { thscode: code })
        .then((r) => {
          if (live) setError(r.errors.join('；'));
        })
        .catch((e) => live && setError(e.message))
        .finally(() => live && setLoading(false));
    }
    return () => {
      live = false;
    };
  }, [code, s.connection.hasKey, stock.requested]);

  useEffect(() => {
    let live = true;
    setMinutes({ code, bars: [], gaps: [] });
    window.terminal
      .call('minutes', { thscode: code })
      .then((r) => live && setMinutes({ ...r, code }))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [code, s.samples[code]]);

  const m = minutes.code === code ? minutes : { bars: [], gaps: [] };
  const bars =
    period === 'daily' ? (h?.item ?? []).map(line) : latestTradingDayKLines(m.bars.map(line));

  async function command(name: string, args: any = {}) {
    setBusy(true);
    setError('');
    try {
      await window.terminal.call(name, args);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const watched = s.watchlist.some((x: Stock) => x.thscode === code);

  return (
    <section className="instrument" aria-label="个股详情" data-symbol={code}>
      <div className="instrument-head">
        <div>
          <small>A-SHARE / {code}</small>
          <h2>
            {stock.name || s.watchlist.find((x: Stock) => x.thscode === code)?.name || code}
          </h2>
        </div>
        <div className="row">
          <button
            disabled={busy}
            onClick={() =>
              command(watched ? 'watchRemove' : 'watchAdd', {
                thscode: code,
                name: stock.name || code,
              })
            }
          >
            {watched ? '★ 已自选' : '☆ 加自选'}
          </button>
          {close && (
            <button className="return" onClick={close}>
              返回列表 Esc
            </button>
          )}
        </div>
      </div>
      <div className="instrument-quote">
        <strong className={cls(q?.price_change_ratio_pct)}>{num(q?.last_price)}</strong>
        <b className={cls(q?.price_change_ratio_pct)}>{pct(q?.price_change_ratio_pct)}</b>
        <span>
          开 <em>{num(q?.open_price)}</em>
        </span>
        <span>
          高 <em className="up">{num(q?.high_price)}</em>
        </span>
        <span>
          低 <em className="down">{num(q?.low_price)}</em>
        </span>
        <span>
          额 <em>{amount(q?.turnover)}</em>
        </span>
      </div>
      <div className="instrument-tools">
        <div className="segmented">
          {[
            ['daily', '日 K'],
            ['intraday', '分时'],
            ['minute', '分钟 K'],
          ].map(([k, v]) => (
            <button
              key={k}
              className={period === k ? 'selected' : ''}
              onClick={() => setPeriod(k)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="row">
          <span className="chart-unit">
            CNY ·{' '}
            {period === 'daily'
              ? '未复权'
              : s.connection?.publicSupplement
                ? '公开分时 / 本地'
                : '快照采样'}
          </span>
          <button disabled={busy || loading} onClick={() => command('detail', { thscode: code })}>
            刷新
          </button>
          <button
            disabled={busy}
            onClick={() => command('sampling', { enabled: !s.connection.sampling })}
          >
            {s.connection.sampling ? '停止采样' : '采样当前股'}
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className="detail-error">
          {error}
        </div>
      )}
      {period !== 'daily' ? (
        <MinuteReplay s={s} code={code} mode={period} initialDate={stock.reviewDate} />
      ) : (
        <div className="chart-stage">
          <KLineChart
            key={code + period}
            lines={bars}
            symbol={code}
            state={loading && !bars.length ? 'loading' : bars.length ? 'ready' : 'idle'}
            mode="daily"
            periodLabel="日K"
            timeZone="Asia/Shanghai"
          />
        </div>
      )}
      <div className="instrument-meta">
        <span>
          {period === 'daily'
            ? `${h?.item?.length ?? 0} 根日 K · 量 / 股`
            : `${m.bars.length} 分钟采样 · 内部缺 ${m.gaps.reduce((a: number, g: any) => a + g.missingMinutes, 0)} 分钟`}
        </span>
        <span>
          {stamp(period === 'daily' ? h?.timestamp : q?.timestamp)}{' '}
          {loading ? '· 更新中' : '· 缓存'}
        </span>
      </div>
      {period === 'daily' && (
        <details className="history-range">
          <summary>
            日 K 区间 · {h?.start || '未获取'} → {h?.end || '未获取'}
            {h?.rangeMode === 'manual' ? ' · 手动区间保护中' : ''}
          </summary>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              command('history', { thscode: code, start, end, manual: true });
            }}
          >
            <input
              aria-label="日K起始日期"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
            <input
              aria-label="日K结束日期"
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
            <button disabled={busy}>获取区间日 K</button>
          </form>
        </details>
      )}
      <div className="instrument-facts">
        <span>
          昨收 <b>{num(q?.prev_price)}</b>
        </span>
        <span>
          成交量 <b>{amount(q?.volume)} 股</b>
        </span>
        <span>
          行情时间 <b>{stamp(q?.timestamp)}</b>
        </span>
        <span>↑ ↓ 切股 · 滚轮缩放K线 · Esc 返回</span>
      </div>
    </section>
  );
}

export function SectorBoard({
  s,
  open,
  compact = false,
  changeTab,
}: {
  s: any;
  open: Open;
  compact?: boolean;
  changeTab?: () => void;
}) {
  const [tag, setTag] = useState('cn_concept'),
    [ascending, setAscending] = useState(false),
    [query, setQuery] = useState(''),
    [flowSearch, setFlowSearch] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [chosen, setChosen] = useState<Stock | null>(null),
    [members, setMembers] = useState<any>(null);
  const [memberLoading, setMemberLoading] = useState(false),
    [sort, setSort] = useState('desc');
  const [viewMode, setViewMode] = useState<'heat' | 'change' | 'volume' | 'flow'>('heat');

  useEffect(() => {
    if (chosen && !compact) {
      requestAnimationFrame(() =>
        document
          .querySelector(viewMode === 'flow' ? '.sector-flow' : '.sector-candles')
          ?.scrollIntoView({ block: 'start', behavior: 'instant' }),
      );
    }
  }, [chosen?.thscode, viewMode]);

  const requestId = useRef(0);
  const data = s.sectors?.[tag];
  const allRows: Stock[] = ascending ? [...(data?.item ?? [])].reverse() : data?.item ?? [];
  const rows = allRows.filter((r: Stock) => `${r.name}${r.thscode}`.includes(query));
  const flowChoices = allRows.filter((r: Stock) =>
    `${r.name}${r.thscode}`.toLowerCase().includes(flowSearch.trim().toLowerCase()),
  );

  async function refresh() {
    setBusy(true);
    setError('');
    try {
      await window.terminal.call('sectors', { tag });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function select(r: Stock) {
    const id = ++requestId.current;
    setChosen({ ...r, tag });
    setMembers(null);
    setError('');
    setMemberLoading(true);
    try {
      const x = await window.terminal.call('members', { thscode: r.thscode });
      if (id !== requestId.current) return;
      setMembers(x);
      if (x.item.length) {
        const quotes = await window.terminal.call('memberQuotes', {
          codes: x.item.map((v: Stock) => v.thscode),
        });
        if (id === requestId.current) {
          setMembers({ ...x, quotes });
          if (quotes.errors.length) setError('成分行情：' + quotes.errors.join('；'));
        }
      }
    } catch (e: any) {
      if (id === requestId.current) setError(e.message);
    } finally {
      if (id === requestId.current) setMemberLoading(false);
    }
  }

  const memberRows = [...(members?.item ?? [])].sort((a: Stock, b: Stock) => {
    const x = s.quotes[a.thscode]?.price_change_ratio_pct,
      y = s.quotes[b.thscode]?.price_change_ratio_pct;
    if (typeof x !== 'number') return typeof y === 'number' ? 1 : a.thscode.localeCompare(b.thscode);
    if (typeof y !== 'number') return -1;
    return sort === 'desc' ? y - x : x - y;
  });

  // Compact sidebar version in MarketDesk
  if (compact) {
    return (
      <section className="sector-board compact-board" aria-label="板块排行">
        <div className="desk-title">
          <h3>板块涨跌排行</h3>
          <button onClick={changeTab}>全部 ↗</button>
          <button disabled={busy} onClick={refresh}>
            {busy ? '获取中…' : '获取排行'}
          </button>
        </div>
        <div className="board-controls">
          <div className="segmented">
            {[
              ['cn_concept', '概念'],
              ['industry', '行业'],
            ].map(([k, v]) => (
              <button
                key={k}
                className={tag === k ? 'selected' : ''}
                onClick={() => {
                  requestId.current++;
                  setTag(k);
                  setChosen(null);
                  setMembers(null);
                }}
              >
                {v}
              </button>
            ))}
          </div>
          <button onClick={() => setAscending(!ascending)}>
            {ascending ? '跌幅优先 ↑' : '涨幅优先 ↓'}
          </button>
        </div>
        <p className="coverage">
          覆盖 {data?.covered ?? 0}/{data?.total ?? '—'} ·{' '}
          {data?.complete ? '完整' : '未获取 / 部分覆盖'}
          <br />
          {stamp(data?.timestamp)}
        </p>
        {error && (
          <p role="alert" className="detail-error">
            {error}
          </p>
        )}
        <div className="sector-body">
          <div className="sector-ranking stock-scroll" aria-label="板块涨跌列表">
            {rows.length ? (
              rows.map((r: Stock, i: number) => (
                <button
                  key={r.thscode}
                  data-sector={r.thscode}
                  className={`sector-item ${chosen?.thscode === r.thscode ? 'selected' : ''}`}
                  onClick={() => select(r)}
                >
                  <i>{i + 1}</i>
                  <span>{r.name}</span>
                  <b className={cls(r.price_change_ratio_pct)}>{pct(r.price_change_ratio_pct)}</b>
                  <span className="sector-amount">
                    {amount(r.turnover)}
                    <small>{amount(r.volume)} 股</small>
                  </span>
                </button>
              ))
            ) : (
              <div className="compact-empty">
                点击获取排行
                <br />
                <small>目录全量 · 指数批量快照</small>
              </div>
            )}
          </div>
          {chosen && (
            <div className="sector-members">
              <div className="desk-title">
                <h3>{chosen.name} · 成分</h3>
                <button
                  onClick={() => {
                    requestId.current++;
                    setChosen(null);
                    setMembers(null);
                  }}
                >
                  返回排行
                </button>
              </div>
              <p className="coverage">
                当前成分 {members?.item.length ?? '—'} 只 · 报价{' '}
                {members?.quotes?.covered ?? 0}/{members?.item.length ?? '—'}
              </p>
              {members ? (
                <StockList rows={memberRows} s={s} selected="" open={open} label="板块成分" />
              ) : (
                <div className="compact-empty">
                  {memberLoading ? '正在加载成分…' : '成分加载失败'}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  // Full Sector Studio page: mirrors ReviewWorkspace navigation tabs!
  const chosenPanel = chosen && (
    <div className="sector-members sector-detail-panel">
      <SectorCandles s={s} sector={chosen} />
      <div className="desk-title">
        <h3>
          {chosen.name} ({chosen.thscode}) · 成分股
        </h3>
        <button
          onClick={() => {
            requestId.current++;
            setChosen(null);
            setMembers(null);
          }}
        >
          收起成分
        </button>
      </div>
      <p className="coverage">
        当前成分 {members?.item.length ?? '—'} 只 · {stamp(members?.timestamp)}
        <br />
        报价覆盖 {members?.quotes?.covered ?? 0}/{members?.item.length ?? '—'} ·{' '}
        {memberLoading
          ? '报价加载中…'
          : members?.quotes?.errors?.length
            ? '部分失败，可重选重试'
            : '按需查询完成'}
      </p>
      <div className="board-controls">
        <button
          aria-label="成分涨跌排序"
          onClick={() => setSort(sort === 'desc' ? 'asc' : 'desc')}
        >
          {sort === 'desc' ? '涨幅优先 ↓' : '跌幅优先 ↑'}
        </button>
      </div>
      {members ? (
        <StockList rows={memberRows} s={s} selected="" open={open} label="板块成分" />
      ) : (
        <div className="compact-empty">
          {memberLoading ? '正在加载成分…' : '成分加载失败，请重选板块重试'}
        </div>
      )}
    </div>
  );

  return (
    <section className="sector-board full-board review-v3" aria-label="板块排行">
      <div className="review-navigation">
        <div>
          <small>SECTOR STUDIO</small>
          <h2>板块排行</h2>
        </div>
        <div className="segmented" aria-label="板块分类">
          {[
            ['cn_concept', '概念板块'],
            ['industry', '行业板块'],
          ].map(([k, v]) => (
            <button
              key={k}
              className={tag === k ? 'selected' : ''}
              onClick={() => {
                requestId.current++;
                setTag(k);
                setChosen(null);
                setMembers(null);
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="segmented sector-mode-tabs" role="tablist" aria-label="板块涨幅显示方式">
          {[
            ['heat', '矩形热图'],
            ['change', '涨跌榜单'],
            ['volume', '量能榜单'],
            ['flow', '资金曲线'],
          ].map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={viewMode === k}
              data-sector-view={k}
              className={viewMode === k ? 'selected' : ''}
              onClick={() => setViewMode(k as any)}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="primary" disabled={busy} onClick={refresh}>
          {busy ? '批量获取中…' : '获取排行'}
        </button>
      </div>

      <p className="coverage">
        {tag === 'cn_concept' ? '概念' : '行业'} · 覆盖 {data?.covered ?? 0}/{data?.total ?? '—'} ·{' '}
        {data?.complete ? '完整' : '未获取 / 部分覆盖'} · {stamp(data?.timestamp)}
      </p>
      {error && (
        <p role="alert" className="detail-error">
          {error}
        </p>
      )}
      {data?.errors?.map((e: any, i: number) => (
        <p key={i} className="detail-error">
          批次{e.batch}：{e.message}
        </p>
      ))}

      {viewMode === 'heat' && (
        <>
          <SectorHeat
            s={s}
            tag={tag}
            viewMode="heat"
            onSelect={select}
            selectedCode={chosen?.thscode || ''}
          />
          {chosenPanel}
        </>
      )}

      {viewMode === 'volume' && (
        <>
          <SectorHeat
            s={s}
            tag={tag}
            viewMode="rank"
            onSelect={select}
            selectedCode={chosen?.thscode || ''}
          />
          {chosenPanel}
        </>
      )}

      {viewMode === 'change' && (
        <>
          <div className="v3-controls">
            <button onClick={() => setAscending(!ascending)}>
              {ascending ? '跌幅优先 ↑' : '涨幅优先 ↓'}
            </button>
            <input
              aria-label="板块搜索"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索板块名称或代码"
            />
            <small>共 {rows.length} 个板块 · 点击查看日K/周K与成分股</small>
          </div>
          <div className="sector-body">
            <div className="sector-ranking stock-scroll" aria-label="板块涨跌列表">
              {rows.length ? (
                rows.map((r: Stock, i: number) => (
                  <button
                    key={r.thscode}
                    data-sector={r.thscode}
                    className={`sector-item ${chosen?.thscode === r.thscode ? 'selected' : ''}`}
                    onClick={() => select(r)}
                  >
                    <i>{i + 1}</i>
                    <span>
                      {r.name}
                      <small>{r.thscode}</small>
                    </span>
                    <b className={cls(r.price_change_ratio_pct)}>{pct(r.price_change_ratio_pct)}</b>
                    <span className="sector-amount">
                      {amount(r.turnover)}
                      <small>{amount(r.volume)} 股</small>
                    </span>
                  </button>
                ))
              ) : (
                <div className="compact-empty">
                  点击右上角「获取排行」
                  <br />
                  <small>目录全量 · 指数批量快照</small>
                </div>
              )}
            </div>
            {chosenPanel}
          </div>
        </>
      )}

      {viewMode === 'flow' && (
        <div className="sector-flow">
          <div className="v3-controls flow-sector-search">
            <b>快速搜索板块加入对比</b>
            <input
              aria-label="搜索加入曲线板块"
              placeholder="输入板块名或代码快速筛选…"
              value={flowSearch}
              onChange={(e) => setFlowSearch(e.target.value)}
            />
            <small>匹配 {flowChoices.length} 个已加载板块</small>
          </div>
          <div className="v3-controls flow-sector-choices">
            {flowChoices.slice(0, 80).map((r: Stock) => (
              <button key={r.thscode} onClick={() => setChosen({ ...r, tag })}>
                ＋ {r.name}
              </button>
            ))}
            {!flowChoices.length && (
              <small>暂无已加载板块，可先点「获取排行」或在下方「加载板块目录」并搜索加入。</small>
            )}
          </div>
          <Dragon
            s={s}
            open={open}
            date={new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })}
            initialSector={chosen}
            hideDaily
          />
        </div>
      )}
    </section>
  );
}

export function MarketDesk({
  s,
  stock,
  open,
  changeTab,
}: {
  s: any;
  stock: Stock;
  open: Open;
  changeTab: () => void;
}) {
  const [query, setQuery] = useState(''),
    [found, setFound] = useState<Stock[]>([]),
    [searching, setSearching] = useState(false);
  const [kind, setKind] = useState('hot'),
    [period, setPeriod] = useState('day'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const board = s.boards?.[kind + ':' + period];

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setSearching(true);
    setError('');
    try {
      const x = await window.terminal.call('search', { q: query });
      setFound(x.item);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSearching(false);
    }
  }
  async function command(name: string, args: any = {}) {
    setBusy(true);
    setError('');
    try {
      await window.terminal.call(name, args);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="trading-desk">
      <section className="watch-dock">
        <div className="desk-title">
          <h3>
            自选证券 <small>{s.watchlist.length}</small>
          </h3>
          <button disabled={busy} onClick={() => command('snapshot')}>
            刷新
          </button>
        </div>
        <form className="desk-search" onSubmit={search}>
          <input
            aria-label="搜索股票"
            placeholder="名称 / 代码搜索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button disabled={searching}>检索</button>
        </form>
        {found.length > 0 && (
          <div className="search-found">
            <div className="desk-title">
              <small>搜索结果 · 点股查看</small>
              <button onClick={() => setFound([])}>收起</button>
            </div>
            <StockList
              rows={found}
              s={s}
              selected={stock.thscode}
              open={open}
              label="搜索结果"
            />
          </div>
        )}
        <StockList
          rows={s.watchlist}
          s={s}
          selected={stock.thscode}
          open={open}
          label="自选列表"
        />
        <form
          className="manual-code"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d{6}\.(SH|SZ|BJ)$/.test(manual)) open({ thscode: manual });
            else setError('请输入完整代码，例如600519.SH');
          }}
        >
          <input
            aria-label="手动个股代码"
            value={manual}
            placeholder="完整代码直接查看"
            onChange={(e) => setManual(e.target.value.toUpperCase())}
          />
          <button>查看</button>
        </form>
        <div className="dock-foot">↑ ↓ 换股 · 滚轮缩放K线</div>
      </section>
      <div className="central-dock">
        <StockDetail s={s} stock={stock} open={open} />
        {error && (
          <p role="alert" className="detail-error">
            {error}
          </p>
        )}
      </div>
      <div className="rank-dock">
        <section className="hot-board" aria-label="同花顺热榜">
          <div className="desk-title">
            <h3>同花顺热榜</h3>
            <select
              aria-label="热榜周期"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="day">日榜</option>
              <option value="hour">小时榜</option>
            </select>
            <button disabled={busy} onClick={() => command('hot', { kind, period })}>
              获取
            </button>
          </div>
          <div className="segmented board-tabs">
            <button
              className={kind === 'hot' ? 'selected' : ''}
              onClick={() => setKind('hot')}
            >
              热股榜
            </button>
            <button
              className={kind === 'skyrocket' ? 'selected' : ''}
              onClick={() => setKind('skyrocket')}
            >
              飙升榜
            </button>
          </div>
          <p className="coverage">
            {board?.item.length ?? 0}/100 上限 · {board?.period === 'hour' ? '小时榜' : '日榜'} ·{' '}
            {stamp(board?.timestamp)}
          </p>
          <StockList
            key={kind}
            rows={board?.item ?? []}
            s={s}
            selected={stock.thscode}
            open={open}
            heat
            label="同花顺榜单"
          />
        </section>
        <SectorBoard s={s} open={open} compact changeTab={changeTab} />
      </div>
    </div>
  );
}

export function AISettings({
  s,
  call,
  sync,
}: {
  s: any;
  call: (n: string, p?: any) => Promise<any>;
  sync: (s: any) => void;
}) {
  const [url, setUrl] = useState(s.ai.url || ''),
    [key, setKey] = useState(''),
    [model, setModel] = useState(s.ai.model || ''),
    [models, setModels] = useState<string[]>([]),
    [search, setSearch] = useState(''),
    [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [loadedBase, setLoadedBase] = useState('');
  useEffect(() => {
    setUrl(s.ai.url || '');
    setModel(s.ai.model || '');
    setConfirm(false);
    setModels([]);
  }, [s.migration?.at]);
  const generation = useRef(0);
  async function load() {
    setBusy(true);
    const id = ++generation.current;
    const r = await call('aiModels', {
      url,
      key: key || undefined,
      confirmBinding: confirm,
    });
    if (r && id === generation.current) {
      setModels(r.models);
      setLoadedBase(r.base);
    }
    setBusy(false);
  }
  return (
    <section className="panel ai-config">
      <h3>OpenAI 兼容服务</h3>
      <label>
        基础地址 / v1 / chat/completions
        <input
          aria-label="AI地址"
          value={url}
          placeholder="https://api.example.com/v1"
          onChange={(e) => {
            generation.current++;
            setUrl(e.target.value);
            setKey('');
            setModels([]);
            setConfirm(false);
          }}
        />
      </label>
      <label>
        AI 密钥
        <input
          aria-label="AI密钥"
          type="password"
          autoComplete="off"
          value={key}
          placeholder={s.connection.hasAIKey ? '已存密钥，留空保留' : '输入本机密钥'}
          onChange={(e) => {
            generation.current++;
            setKey(e.target.value);
            setModels([]);
          }}
        />
      </label>
      <label className="check key-binding">
        <input
          type="checkbox"
          aria-label="确认绑定已有AI密钥"
          checked={confirm}
          onChange={(e) => setConfirm(e.target.checked)}
        />
        我确认将已有 AI 密钥发送并绑定到上方填写的服务地址
      </label>
      <p className="hint">已有绑定：{s.connection.aiBoundBase || '未绑定（旧版导入需明确确认）'}</p>
      <div className="row">
        <button disabled={busy} onClick={load}>
          {busy ? '加载中…' : '加载 / 刷新模型'}
        </button>
        <small>显式 GET /models · 无需先填模型</small>
      </div>
      {models.length > 0 && (
        <div className="model-picker">
          <input
            aria-label="搜索模型"
            placeholder="搜索模型名称"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div role="listbox" aria-label="可用模型">
            {models
              .filter((m) => m.toLowerCase().includes(search.toLowerCase()))
              .map((m) => (
                <button
                  key={m}
                  role="option"
                  aria-selected={model === m}
                  onClick={() => setModel(m)}
                >
                  {m}
                </button>
              ))}
          </div>
          <small>
            {models.length} 个模型 · {loadedBase}
          </small>
        </div>
      )}
      <label>
        模型（支持手动输入）
        <input
          aria-label="AI模型"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder="选择模型或手动输入"
        />
      </label>
      <div className="row">
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await call('aiSettings', {
              url,
              model,
              key: key || undefined,
              confirmBinding: confirm,
            });
            if (r) {
              sync(r);
              setKey('');
              setConfirm(false);
            }
            setBusy(false);
          }}
        >
          保存 AI 配置
        </button>
        <button
          onClick={async () => {
            const r = await call('credentials', { ai: '' });
            if (r) {
              setKey('');
              setModels([]);
            }
          }}
        >
          删除 AI 密钥
        </button>
      </div>
    </section>
  );
}
