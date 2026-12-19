import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { KLineChart } from './components/KLineChart';
import { latestTradingDayKLines } from './lib/kline';
import './style.css';
import './terminal.css';
import { ReviewWorkspace, NewsTimeline } from './ReviewV3';
import { MarketDesk, SectorBoard, StockDetail, AISettings, type Stock } from './Desk';
const StockContext = React.createContext<(r: Stock, list?: Stock[]) => void>(() => {});

declare global {
  interface Window {
    terminal: {
      call: (name: string, p?: any) => Promise<any>;
      subscribe: (cb: (s: any) => void) => () => void;
    };
  }
}
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const n = (x: any, d = 2) =>
  typeof x === 'number' && Number.isFinite(x)
    ? x.toLocaleString('zh-CN', {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      })
    : '—';
const time = (x: any) =>
  x
    ? new Date(x).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour12: false,
      })
    : '无有效时间';
const toLine = (b: any) => ({
  time: new Date(b.date_ms).toISOString(),
  open: b.open_price,
  high: b.high_price,
  low: b.low_price,
  close: b.close_price,
  volume: b.volume ?? 0,
  amount: b.turnover ?? 0,
  previous_close: b.previous_close,
});
const tabs = [
  ['market', '行情工作台', '01'],
  ['sectors', '板块排行', '02'],
  ['review', '独立复盘', '03'],
  ['strategy', '策略实验室', '03'],
  ['paper', '模拟交易', '04'],
  ['alerts', '信号中心', '05'],
  ['diary', '交易日志', '06'],
  ['ai', 'AI 研究', '07'],
  ['settings', '连接设置', '08'],
];
function App() {
  const [stock, setStock] = useState<Stock>({ thscode: '600519.SH', requested: false });
  const [detailOpen, setDetailOpen] = useState(false);
  const [sequence, setSequence] = useState<Stock[]>([]);
  const [s, setS] = useState<any>(null),
    [tab, setTab] = useState('market'),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [error, setError] = useState(''),
    [symbol, setSymbol] = useState('600519.SH'),
    [query, setQuery] = useState(''),
    [found, setFound] = useState<any[]>([]),
    [period, setPeriod] = useState('daily'),
    [start, setStart] = useState(`${new Date().getFullYear() - 1}-01-01`),
    [end, setEnd] = useState(today()),
    [minutes, setMinutes] = useState<any>({ bars: [], gaps: [] });
  const [reviewSelection, setReviewSelection] = useState<{stock:Stock,date:string}|null>(null);
  const [reviewDate, setReviewDate] = useState(today()),
    [reviewKind, setReviewKind] = useState('pool'),
    [theme, setTheme] = useState(''),
    [minBoards, setMinBoards] = useState(1),
    [noST, setNoST] = useState(true),
    [catalog, setCatalog] = useState<any[]>([]),
    [tag, setTag] = useState('cn_concept'),
    [sectorQuery, setSectorQuery] = useState(''),
    [members, setMembers] = useState<any[]>([]),
    [matrix, setMatrix] = useState(false);
  const [strategyText, setStrategyText] = useState(''),
    [initial, setInitial] = useState(100000),
    [commission, setCommission] = useState(0.0003),
    [stamp, setStamp] = useState(0.0005),
    [slip, setSlip] = useState(0.0005),
    [limit, setLimit] = useState(0.1),
    [qty, setQty] = useState(100),
    [direction, setDirection] = useState('above'),
    [threshold, setThreshold] = useState('');
  const [diaryDate, setDiaryDate] = useState(today()),
    [draft, setDraft] = useState<any>({}),
    [dirty, setDirty] = useState(false),
    [financial, setFinancial] = useState(''),
    [aiKey, setAiKey] = useState(''),
    [aiURL, setAiURL] = useState(''),
    [aiModel, setAiModel] = useState(''),
    [prompt, setPrompt] = useState(''),
    [context, setContext] = useState(false),
    [answer, setAnswer] = useState('');
  useEffect(() => {
    window.terminal
      .call('state')
      .then((x) => {
        setS(x);
        setStrategyText(JSON.stringify(x.strategy, null, 2));
        setAiURL(x.ai.url);
        setAiModel(x.ai.model);
        setDraft(x.diary[diaryDate] ?? {});
      })
      .catch((e) => setError(e.message));
    return window.terminal.subscribe(setS);
  }, []);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '日志尚未保存';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
  useEffect(() => { if (!msg) return; const timer = setTimeout(() => setMsg(''), 2800); return () => clearTimeout(timer); }, [msg]);
  async function run(task: () => Promise<any>, success = '操作完成') {
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const r = await task();
      setMsg(r?.message ?? success);
      return r;
    } catch (e: any) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  const call = (name: string, p: any = {}, success = '操作完成') =>
    run(() => window.terminal.call(name, p), success);
  async function saveDiary() {
    const r = await call(
      'diary',
      { date: diaryDate, content: draft },
      '日志已保存到本地数据目录',
    );
    if (r) setDirty(false);
    return r;
  }
  async function changeDiary(d: string) {
    if (dirty && !(await saveDiary())) return;
    setDiaryDate(d);
    setDraft(s.diary[d] ?? {});
    setDirty(false);
  }
  const openStock = (r: Stock, list?: Stock[]) => {
    if (!/^\d{6}\.(SH|SZ|BJ)$/.test(r.thscode)) return;
    setSymbol(r.thscode); setStock({ ...r, reviewDate:r.reviewDate || (tab === 'review' ? reviewDate : undefined), requested: true }); setDetailOpen(true);
    if (list) setSequence(list);
  };
  const choose = (c: string) => openStock({ thscode: c });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return;
      if (e.key === 'Escape') { setDetailOpen(false); return; }
      if (!['ArrowDown','ArrowUp'].includes(e.key) || !sequence.length || (tab !== 'market' && !detailOpen)) return;
      const i = sequence.findIndex(x => x.thscode === stock.thscode);
      const next = sequence[Math.max(0,Math.min(sequence.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      e.preventDefault(); openStock(next);
    };
    window.addEventListener('keydown',handler);
    return () => window.removeEventListener('keydown',handler);
  }, [stock.thscode, sequence, tab, detailOpen]);
  if (!s)
    return (
      <div className="boot">
        Wole stock · 正在读取独立本地数据…
        {error && <p className="error">{error}</p>}
      </div>
    );
  const q = s.quotes[symbol],
    h = s.history[symbol],
    hist = h?.item ?? [],
    intraday = latestTradingDayKLines(minutes.bars.map(toLine)),
    lines = period === 'daily' ? hist.map(toLine) : intraday;
  const pool = s.market.pool?.item ?? [],
    filtered = (s.market[reviewKind]?.item ?? []).filter(
      (r: any) =>
        (!noST || !r.is_st) &&
        (r.continue_day_cnt ?? 1) >= minBoards &&
        (!theme ||
          `${r.limit_up_reason ?? ''} ${r.name} ${r.thscode}`.includes(theme)),
    );
  const groups = Object.entries(
    pool.reduce((a: any, r: any) => {
      const key = r.limit_up_reason || '原因缺失';
      if (!a[key]) a[key] = { count: 0, max: 0 };
      a[key].count++;
      a[key].max = Math.max(a[key].max, r.continue_day_cnt ?? 1);
      return a;
    }, {}),
  ).sort((a: any, b: any) => b[1].count - a[1].count);
  const account = s.paper,
    positions = Object.entries(account.positions).filter(
      ([, p]: any) => p.quantity > 0,
    ),
    bt = s.backtest;
  const button = (label: string, fn: () => void, cls = '') => (
    <button disabled={busy} className={cls} onClick={fn}>
      {label}
    </button>
  );
  const stat = (label: string, value: any, note?: string) => (
    <div className="stat">
      <small>{label}</small>
      <strong>{value}</strong>
      {note && <span>{note}</span>}
    </div>
  );
  return (
    <StockContext.Provider value={openStock}><div className="app">
      <aside>
        <div className="brand">
          <div className="mark">W</div>
          <span className="brand-word">Wole stock</span>
        </div>
        <nav>
          {tabs.map(([key, label, index], navIndex) => (
            <button
              key={key}
              data-tab={key}
              className={tab === key ? 'active' : ''}
              onClick={() => { setTab(key); setDetailOpen(false); }}
            >
              <span>{String(navIndex + 1).padStart(2,'0')}</span>
              {label}
              {key === 'alerts' && s.alerts.some((a: any) => a.enabled) && (
                <i />
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className="dot" />
          本地研究
          <p>
            按需行情
            <br />
            模拟交易
          </p>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div>
            <span className="eyebrow">A-SHARE / RESEARCH DESK</span>
            <h1>{tabs.find((t) => t[0] === tab)?.[1]}</h1>
          </div>
          <div className="top-status">
            <span className={`pill ${s.connection.hasKey ? 'ok' : ''}`}>
              {s.connection.hasKey ? '密钥已加密保存' : '离线 · 尚未配置密钥'}
            </span>
            <span className="pill">模拟交易</span>
            <time>{today()} · 上海时区</time>
          </div>
        </header>
        <main aria-busy={busy}>
          {s.connection.pendingRestart && <div className="import-banner" role="alert">旧版数据与加密配置已导入，请重启以启用密钥。{button('重启以启用导入密钥', () => call('restartImported'))}</div>}
          {s.connection.credentialError && <div className="import-banner error" role="alert">{s.connection.credentialError}</div>}
          {(error || msg || busy) && (
            <div
              role="status"
              className={`notice ${error ? 'error' : busy ? 'loading' : ''}`}
            >
              {busy ? '正在处理，请稍候…' : error || msg}
              {!busy && (
                <button
                  onClick={() => {
                    setError('');
                    setMsg('');
                  }}
                >
                  ×
                </button>
              )}
            </div>
          )}
          {tab === 'market' && <MarketDesk s={s} stock={stock} open={openStock} changeTab={() => { setTab('sectors'); setDetailOpen(false); }}/>}
          {tab === 'sectors' && <SectorBoard s={s} open={openStock}/>}
          {tab === 'review' && (
            <ReviewWorkspace s={s} open={openStock} date={reviewDate} onDate={setReviewDate}>
              <section className="panel">
                <div className="panel-title">
                  <div>
                    <h3>短线情绪 / 涨停复盘</h3>
                    <p className="hint">
                      涨停、跌停、炸板按页完整获取；部分失败单独标明。板块分组来自涨停原因文本。
                    </p>
                  </div>
                  <div className="row">
                    <input
                      aria-label="复盘日期"
                      type="date"
                      value={reviewDate}
                      onChange={(e) => setReviewDate(e.target.value)}
                    />
                    {button(
                      '获取当日复盘',
                      () => call('market', { date: reviewDate }),
                      'primary',
                    )}
                  </div>
                </div>
                <div className="stats">
                  {stat(
                    '涨停家数',
                    s.market.pool ? s.market.pool.item.length : '—',
                    s.market.pool?.complete ? '完整股票池' : '未获取/不完整',
                  )}
                  {stat(
                    '跌停家数',
                    s.market.down ? s.market.down.item.length : '—',
                  )}
                  {stat(
                    '炸板家数',
                    s.market.broken ? s.market.broken.item.length : '—',
                  )}
                  {stat(
                    '最高连板',
                    pool.length
                      ? Math.max(
                          ...pool.map((r: any) => r.continue_day_cnt ?? 1),
                        )
                      : '—',
                  )}
                  {stat(
                    '封板率',
                    s.market.pool && s.market.broken
                      ? n(
                          (pool.length /
                            (pool.length + s.market.broken.item.length || 1)) *
                            100,
                        ) + '%'
                      : '—',
                    '本地：涨停/(涨停+炸板)',
                  )}
                </div>
                <p className="hint">
                  缓存交易日：{s.market.date ?? '无'} ·{' '}
                  {time(s.market.receivedAt)}；非交易日可能返回空结果。
                </p>
                {Object.entries(s.market.errors ?? {}).map(([k, v]: any) => (
                  <p className="error" key={k}>
                    {k}：{v}
                  </p>
                ))}
              </section>
              <div className="review-grid">
                <section className="panel">
                  <div className="panel-title">
                    <h3>连板梯队 / 复盘选股</h3>
                    <span>{filtered.length} 家</span>
                  </div>
                  <div className="segmented">{[['pool','涨停'],['down','跌停'],['broken','炸板']].map(([k,v]) => <button key={k} data-review-kind={k} className={reviewKind === k ? 'selected' : ''} onClick={() => setReviewKind(k)}>{v}</button>)}</div>
                  <div className="row filters">
                    <input
                      aria-label="原因筛选"
                      placeholder="名称 / 代码 / 涨停原因"
                      value={theme}
                      onChange={(e) => setTheme(e.target.value)}
                    />
                    <label>
                      至少
                      <select
                        value={minBoards}
                        onChange={(e) => setMinBoards(+e.target.value)}
                      >
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                          <option key={i} value={i}>
                            {i} 板
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={noST}
                        onChange={(e) => setNoST(e.target.checked)}
                      />
                      排除 ST
                    </label>
                  </div>
                  <Table
                    headers={[
                      '证券',
                      '连板',
                      '首次封板',
                      '涨停原因',
                      '开板次数',
                      '自选',
                    ]}
                    rows={filtered.map((r: any) => [
                      <button
                        className="link"
                        onClick={() => { setReviewSelection({stock:r,date:reviewDate}); openStock(r, filtered); }}
                      >
                        {r.name}
                        <small>{r.thscode}</small>
                      </button>,
                      r.continue_day_text ?? r.continue_day_cnt,
                      r.limit_up_time,
                      r.limit_up_reason ?? '—',
                      r.open_times ?? '—',
                      button('＋', () =>
                        call('watchAdd', { thscode: r.thscode, name: r.name }),
                      ),
                    ])}
                  />
                  {button('获取官方近30日连板矩阵', async () => {
                    const r = await call('ladder');
                    if (r) setMatrix(true);
                  })}
                  {reviewSelection && <NewsTimeline s={s} code={reviewSelection.stock.thscode} date={reviewDate} open={openStock}/>}
                  {matrix && (
                    <>
                      <p className="hint">
                        官方近30交易日连板矩阵 ·
                        次日晋级结果仅供复盘，不参与策略指标。
                      </p>
                      <Table
                        headers={[
                          '交易日',
                          '二板',
                          '三板',
                          '四板',
                          '五板',
                          '六板',
                          '七板及以上',
                        ]}
                        rows={(s.market.ladder?.item ?? []).map((day: any) => [
                          day.date,
                          ...[
                            'two_board',
                            'three_board',
                            'four_board',
                            'five_board',
                            'six_board',
                            'seven_over',
                          ].map((level) => (
                            <div className="ladder-cell">
                              {(day.boards?.[level] ?? []).map((stock: any) => (
                                <button
                                  key={stock.thscode}
                                  onClick={() => { setReviewDate(day.date); setReviewSelection({stock,date:day.date}); }}
                                  title={`${stock.thscode} · 次日封板 ${stock.seal_nextday === null ? '未知' : stock.seal_nextday ? '是' : '否'}`}
                                >
                                  {stock.name}
                                  <small>{stock.board_num}板</small>
                                </button>
                              ))}
                            </div>
                          )),
                        ])}
                      />
                    </>
                  )}
                </section>
                <section className="panel theme-panel">
                  <h3>原因热度</h3>
                  <p className="hint">
                    按原因完整文本分组，非官方板块涨幅排行。
                  </p>
                  <div className="theme-scroll">
                    {groups.length ? (
                      groups.slice(0, 25).map(([name, g]: any) => (
                        <button
                          className="theme"
                          key={name}
                          onClick={() =>
                            setTheme(name === '原因缺失' ? '' : name)
                          }
                        >
                          <span>{name}</span>
                          <b>{g.count} 家</b>
                          <small>最高{g.max}板</small>
                        </button>
                      ))
                    ) : (
                      <div className="empty">暂无涨停原因数据</div>
                    )}
                  </div>
                </section>
              </div>

            </ReviewWorkspace>
          )}
          {tab === 'strategy' && (
            <div className="two-col">
              <section className="panel">
                <div className="panel-title">
                  <h3>策略编写</h3>
                  <span>条件 DSL / v1</span>
                </div>
                <p className="hint">
                  只允许历史前缀指标条件，全部条件同时满足。无任意脚本执行和未来数据访问。
                </p>
                <textarea
                  className="code-editor"
                  aria-label="策略代码"
                  spellCheck={false}
                  value={strategyText}
                  onChange={(e) => setStrategyText(e.target.value)}
                />
                <div className="row">
                  {button(
                    '校验并保存策略',
                    () =>
                      run(
                        async () =>
                          window.terminal.call('strategy', {
                            strategy: JSON.parse(strategyText),
                          }),
                        '策略已保存',
                      ),
                    'primary',
                  )}
                  {button('载入已保存策略', () =>
                    setStrategyText(JSON.stringify(s.strategy, null, 2)),
                  )}
                </div>
                <details open>
                  <summary>语法与执行规则</summary>
                  <p className="hint">
                    op：above_ma / below_ma / cross_up / cross_down / return_gt
                    / return_lt；period 为2–250。return 条件另需
                    value（百分数）。buy / sell 数组使用
                    AND。以当根收盘价计算均线和收益，下一交易日开盘成交；最后一根信号不成交。
                  </p>
                  <p className="hint">
                    仅单标的、无杠杆。数据为未复权，不自动处理分红送转；有除权事件的区间须另作处理。今日整根K线被排除；不回填、不使用当前板块名单模拟历史选股。
                  </p>
                </details>
              </section>
              <section className="panel">
                <h3>历史回测</h3><div className="row date-row"><label>取数起始<input aria-label="回测起始日期" type="date" value={start} onChange={e => setStart(e.target.value)}/></label><label>取数结束<input aria-label="回测结束日期" type="date" value={end} onChange={e => setEnd(e.target.value)}/></label>{button('获取回测区间日 K', () => call('history',{ thscode: symbol, start, end, manual:true }))}</div>
                <div className="form-grid">
                  <label>
                    完整股票代码
                    <input
                      aria-label="回测股票"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                    />
                  </label>
                  <label>
                    初始资金 / 元
                    <input
                      type="number"
                      value={initial}
                      onChange={(e) => setInitial(+e.target.value)}
                    />
                  </label>
                  <label>
                    佣金率（最低5元）
                    <input
                      type="number"
                      step="0.0001"
                      value={commission}
                      onChange={(e) => setCommission(+e.target.value)}
                    />
                  </label>
                  <label>
                    卖出印花税率
                    <input
                      type="number"
                      step="0.0001"
                      value={stamp}
                      onChange={(e) => setStamp(+e.target.value)}
                    />
                  </label>
                  <label>
                    单边滑点率
                    <input
                      type="number"
                      step="0.0001"
                      value={slip}
                      onChange={(e) => setSlip(+e.target.value)}
                    />
                  </label>
                  <label>
                    一字涨跌停限制
                    <select
                      value={limit}
                      onChange={(e) => setLimit(+e.target.value)}
                    >
                      {[0.05, 0.1, 0.2, 0.3].map((v) => (
                        <option key={v} value={v}>
                          {v * 100}%
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="hint">
                  使用该股已有日K缓存（{hist.length}
                  根）。请在上方按目标区间取数；手动区间不会被详情自动取数覆盖。策略须先保存。
                </p>
                {button(
                  '运行本地历史回测',
                  () =>
                    call(
                      'backtest',
                      {
                        thscode: symbol,
                        options: {
                          initial,
                          commission,
                          stamp,
                          minCommission: 5,
                          slippage: slip,
                          limitPct: limit,
                        },
                      },
                      '回测完成',
                    ),
                  'primary',
                )}
                {bt && (
                  <>
                    <p className="hint">
                      {bt.thscode} · {time(bt.runAt)} · {bt.source}
                    </p>
                    <div className="stats compact">
                      {stat('区间收益', n(bt.totalReturnPct) + '%')}
                      {stat('最大回撤', n(bt.maxDrawdownPct) + '%')}
                      {stat(
                        '平仓胜率',
                        bt.winRatePct === null
                          ? '无平仓'
                          : n(bt.winRatePct) + '%',
                      )}
                      {stat('平仓笔数', bt.closedTrades)}
                      {stat('已扣费用', n(bt.totalFees) + '元')}
                      {stat('期末权益', n(bt.end))}
                    </div>
                    <EquityChart curve={bt.curve} />
                    <p className="hint">{bt.assumptions}</p>
                    <p className="hint">
                      未平仓 {bt.quantity} 股 · 现金 {n(bt.cash)} · 拒绝成交{' '}
                      {bt.skipped.length} 次 · 最末待执行信号{' '}
                      {bt.unexecutedSignal ?? '无'}
                    </p>
                    <Table
                      headers={['日期', '方向', '股数', '成交价', '费用']}
                      rows={bt.fills.map((r: any) => [
                        r.date,
                        r.side === 'buy' ? '买入' : '卖出',
                        r.qty,
                        n(r.price, 4),
                        n(r.fee),
                      ])}
                    />
                    <details>
                      <summary>本次参数与策略</summary>
                      <pre>
                        {JSON.stringify(
                          {
                            options: bt.options,
                            strategy: bt.strategy,
                            skipped: bt.skipped,
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  </>
                )}
              </section>
            </div>
          )}
          {tab === 'paper' && (
            <>
              <section className="panel">
                <div className="panel-title">
                  <h3>本地模拟账户</h3>
                  <span className="pill">仅模拟 / CNY</span>
                </div>
                <div className="stats">
                  {stat('初始资金', n(account.initial))}
                  {stat('可用现金', n(account.cash))}
                  {stat('持仓种类', positions.length)}
                  {stat('成交笔数', account.orders.length)}
                </div>
                <p className="hint">
                  费用：佣金万3，最低5元；卖出印花税万5；单边滑点万5；整手100股、T+1。模拟成交不代表盘口可成交。不接实盘。
                </p>
              </section>
              <div className="two-col">
                <section className="panel">
                  <h3>模拟委托</h3>
                  <label>
                    证券代码
                    <input
                      aria-label="模拟证券"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                    />
                  </label>
                  <label>
                    委托股数
                    <input
                      aria-label="模拟数量"
                      type="number"
                      step="100"
                      min="100"
                      value={qty}
                      onChange={(e) => setQty(+e.target.value)}
                    />
                  </label>
                  <p>
                    最新参考：{n(q?.last_price)} 元{' '}
                    <small>{time(q?.timestamp)}</small>
                  </p>
                  <div className="row">
                    {button(
                      '模拟买入',
                      () =>
                        call('paperOrder', {
                          thscode: symbol,
                          side: 'buy',
                          quantity: qty,
                        }),
                      'buy',
                    )}
                    {button(
                      '模拟卖出',
                      () =>
                        call('paperOrder', {
                          thscode: symbol,
                          side: 'sell',
                          quantity: qty,
                        }),
                      'sell',
                    )}
                  </div>
                  <p className="hint">
                    提交时重新取真实快照。只接受交易时段内120秒以内报价，拒绝陈旧行情、无量及一字板。不提供离线虚构成交。
                  </p>
                </section>
                <section className="panel">
                  <h3>持仓</h3>
                  <Table
                    headers={[
                      '证券',
                      '持有/可卖',
                      '成本总额',
                      '缓存市值',
                      '缓存浮盈亏',
                    ]}
                    rows={positions.map(([c, p]: any) => {
                      const price = s.quotes[c]?.last_price;
                      return [
                        c,
                        `${p.quantity} / ${p.lots.filter((l: any) => l.day < today()).reduce((a: number, l: any) => a + l.quantity, 0)}`,
                        n(p.cost),
                        price ? n(price * p.quantity) : '无报价',
                        price ? n(price * p.quantity - p.cost) : '无报价',
                      ];
                    })}
                  />
                  <p className="hint">
                    市值仅按最近缓存估值；请检查行情页时间戳，不视为实时资产。
                  </p>
                </section>
              </div>
              <section className="panel">
                <h3>成交记录</h3>
                <Table
                  headers={[
                    '时间（上海）',
                    '证券',
                    '方向',
                    '数量',
                    '价格',
                    '费用',
                  ]}
                  rows={account.orders.map((r: any) => [
                    time(r.timestamp),
                    r.thscode,
                    r.side === 'buy' ? '买入' : '卖出',
                    r.quantity,
                    n(r.price, 4),
                    n(r.fee),
                  ])}
                />
              </section>
            </>
          )}
          {tab === 'alerts' && (
            <>
              <section className="panel">
                <h3>价格阈值提醒</h3>
                <div className="row">
                  <input
                    aria-label="提醒证券"
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  />
                  <select
                    value={direction}
                    onChange={(e) => setDirection(e.target.value)}
                  >
                    <option value="above">价格 ≥</option>
                    <option value="below">价格 ≤</option>
                  </select>
                  <input
                    aria-label="提醒价格"
                    placeholder="阈值（元）"
                    type="number"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                  />
                  {button(
                    '添加提醒',
                    () =>
                      call('alertAdd', {
                        thscode: symbol,
                        direction,
                        price: Number(threshold),
                      }),
                    'primary',
                  )}
                </div>
                <p className="hint">
                  由手动刷新或开启的30秒采样触发，一次性提醒；仅有效新鲜快照。提醒证券需加入自选才会随采样刷新。关闭应用后不运行。Windows通知可能受系统勿扰设置影响，事件也会保存在本地。
                </p>
                <Table
                  headers={['证券', '条件', '阈值', '状态', '操作']}
                  rows={s.alerts.map((a: any) => [
                    a.thscode,
                    a.direction === 'above' ? '≥' : '≤',
                    n(a.price),
                    a.enabled ? '待触发' : `已触发 ${time(a.triggeredAt)}`,
                    button('移除', () => call('alertRemove', { id: a.id })),
                  ])}
                />
              </section>
              <section className="panel">
                <h3>事件记录</h3>
                <Table
                  headers={['时间', '事件', '内容']}
                  rows={s.events.map((e: any) => [
                    time(e.timestamp),
                    e.title,
                    e.body,
                  ])}
                />
              </section>
            </>
          )}
          {tab === 'diary' && (
            <section className="panel diary">
              <div className="panel-title">
                <div>
                  <h3>交易日志 / 日内复盘</h3>
                  <p className="hint">
                    沿用原交易日记的盘前、盘中、盘后情绪、指数与板块结构。本地保存，可沿用已导入日志。
                  </p>
                </div>
                <div className="row">
                  <input
                    aria-label="日志日期"
                    type="date"
                    value={diaryDate}
                    onChange={(e) => changeDiary(e.target.value)}
                  />
                  {button(
                    dirty ? '保存日志 *' : '保存日志',
                    () => saveDiary(),
                    'primary',
                  )}
                </div>
              </div>
              <p className="hint">
                {dirty
                  ? '尚有未保存更改；切换日期会先保存。'
                  : '已保存 / 无未保存更改。'}{' '}
                上次保存：{time(s.diary[diaryDate]?.updatedAt)}
              </p>
              <div className="diary-grid">
                {[
                  ['premarket', '盘前计划', '关注方向、情景假设与失效条件'],
                  ['intraday', '盘中观察', '价格行为、信号和执行偏差'],
                  ['postmarket_emotion', '盘后情绪', '涨停、连板、亏钱效应'],
                  ['postmarket_index', '指数结构', '量价、趋势与风险'],
                  ['postmarket_sectors', '板块复盘', '主线、轮动和发散'],
                  ['trades', '交易记录', '买卖依据、仓位与费用'],
                  ['lessons', '经验与次日计划', '可检验的改进行动'],
                ].map(([key, label, placeholder]) => (
                  <label key={key}>
                    {label}
                    <textarea
                      aria-label={label}
                      placeholder={placeholder}
                      value={draft[key] ?? ''}
                      onChange={(e) => {
                        setDraft({ ...draft, [key]: e.target.value });
                        setDirty(true);
                      }}
                    />
                  </label>
                ))}
              </div>
              <div className="row">
                <span className="hint">已写日期：</span>
                {Object.keys(s.diary)
                  .sort()
                  .reverse()
                  .slice(0, 30)
                  .map((d) => (
                    <button key={d} onClick={() => changeDiary(d)}>
                      {d}
                    </button>
                  ))}
              </div>
            </section>
          )}
          {tab === 'ai' && (
            <div className="two-col">
              <section className="panel">
                <h3>自定义 AI 分析</h3>
                <p className="hint">
                  仅点击后请求您配置的 OpenAI 兼容 HTTPS
                  服务。模型不调用工具，不下单，不自动刷新数据。
                </p>
                <label>
                  分析问题
                  <textarea
                    aria-label="AI问题"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="例如：基于缓存的涨停池，分析连板梯队的风险。"
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={context}
                    onChange={(e) => setContext(e.target.checked)}
                  />
                  此次发送自选、缓存行情、复盘池和模拟持仓
                </label>
                <p className="hint">
                  默认不发送本地上下文；日志和密钥始终不在上下文中。请先在连接设置配置AI服务。接口费用由您自己的服务决定，此处不会购买任何服务。
                </p>
                {button(
                  '主动请求 AI 分析',
                  async () => {
                    const r = await call('ai', { prompt, context });
                    if (r) setAnswer(r.text);
                  },
                  'primary',
                )}
              </section>
              <section className="panel">
                <h3>研究答复</h3>
                <div className="ai-answer">
                  {answer ||
                    '尚未调用。答复来自自定义服务，应核查事实和行情时效。'}
                </div>
              </section>
            </div>
          )}
          {tab === 'settings' && (
            <div className="two-col">
              <section className="panel">
                <h3>同花顺 Financial-API</h3>
                <p className="hint">
                  固定 https://fuyao.aicubes.cn · 请求头
                  X-api-key。密钥不回传到界面、不写日志、不放在URL中。
                </p>
                <label>
                  本地输入密钥
                  <input
                    aria-label="Financial API密钥"
                    type="password"
                    autoComplete="off"
                    value={financial}
                    onChange={(e) => setFinancial(e.target.value)}
                    placeholder={
                      s.connection.hasKey
                        ? '已配置，留空不替换'
                        : '仅在此电脑输入'
                    }
                  />
                </label>
                <div className="row">
                  {button(
                    '加密保存行情密钥',
                    async () => {
                      if (!financial) return setError('请输入密钥');
                      const r = await call('credentials', { financial });
                      if (r) setFinancial('');
                    },
                    'primary',
                  )}
                  {button('测试连接', () => call('testConnection'))}
                  {button('删除行情密钥', async () => {
                    await call('sampling', { enabled: false });
                    await call('credentials', { financial: '' });
                    setFinancial('');
                  })}
                </div>
                <div className="info-list">
                  <p>
                    Windows 安全存储{' '}
                    <b>
                      {s.connection.encrypted
                        ? '可用'
                        : '不可用（拒绝明文保存）'}
                    </b>
                  </p>
                  <p>
                    本地密钥 <b>{s.connection.hasKey ? '已保存' : '未配置'}</b>
                  </p>
                  <p>
                    行情协议 <b>REST / ApiResponse</b>
                  </p>
                  <p>
                    自动更新 <b>无更新器 / 无上游连接</b>
                  </p>
                </div>
                <p className="hint">
                  429 / code
                  4001：秒限流冷却60秒，日额度耗尽暂停到上海时区次日。不会自动换源、购买或请求付费。
                </p>
                <h3>公开行情补充源</h3>
                <label className="check">
                  <input
                    type="checkbox"
                    aria-label="启用公开行情补充源"
                    checked={s.connection.publicSupplement !== false}
                    onChange={(e) =>
                      call(
                        'publicSupplement',
                        { enabled: e.target.checked },
                        e.target.checked ? '已开启公开行情补充源' : '已关闭公开行情补充源',
                      )
                    }
                  />
                  启用公开行情补充源（分时 / 分钟K / 龙虎榜逐席位金额 / 异动基准指数）
                </label>
                <p className="hint">
                  同花顺 Financial-API 对外接口暂未开放 A 股分时/分钟K及单个营业部买卖金额。开启本项后仅在主动查看相应页面时向东方财富/腾讯公开行情接口按需取数，绝不携带任何密钥。
                </p>
                <h3>请求预算</h3><p className="hint">今日已请求 {s.connection.usage.requests} / {s.connection.usage.budget} 次 · 内存缓存命中 {s.connection.usage.hits} 次。此为本地上限，服务端实际额度以账户为准。</p><form className="row" onSubmit={e => { e.preventDefault(); const value = new FormData(e.currentTarget).get('budget'); call('budget',{ budget: Number(value) }); }}><input aria-label="每日请求预算" name="budget" type="number" min="1" max="100000" defaultValue={s.connection.usage.budget}/><button>保存预算</button></form>
                <h3>数据与备份</h3><p className="hint">仅空工作台且无密钥时可导入。导入后不会自动联网，AI 旧密钥需确认服务地址；跨电脑通常需重新输入。{s.migration?.message}</p>
                <p className="hint">
                  便携数据存放在本应用旁的 data
                  文件夹，移动应用时请一并保留。可显式导入旧版；仅本地复制，旧版不修改。
                </p>
                <p className="mono wrap">{s.dataPath}</p>
                <div className="row">
                  {button('打开数据目录', () => call('dataFolder'))}
                  {button('本地导入旧版', async () => { const r = await call('importLegacy'); if (r?.ai) { setAiURL(r.ai.url); setAiModel(r.ai.model); setDraft(r.diary[diaryDate] ?? {}); setStrategyText(JSON.stringify(r.strategy,null,2)); } })}
                  {button('导出数据（不含密钥）', () => call('export'))}
                </div>
                <p className="hint">
                  workspace.json 和上一版 .bak 保存本地数据，secrets.bin 使用
                  Windows DPAPI 加密。备份不含密钥；更换电脑需重新输入。
                </p>
              </section>
              <AISettings s={s} call={call} sync={x => { setAiURL(x.ai.url); setAiModel(x.ai.model); }}/>
            </div>
          )}
          {tab !== 'market' && detailOpen && <div className="detail-shade"><div className="detail-drawer"><StockDetail s={s} stock={stock} open={openStock} close={() => setDetailOpen(false)}/></div></div>}
        </main>
        <footer>
          <span>
            <i className="dot" />
            {s.connection.sampling
              ? '采样已启用 · 30秒 · 仅交易时段'
              : '采样已停止'}
            　/　所有时间 Asia/Shanghai
          </span>
          <span>Financial-API · Wole stock · 仅研究与模拟</span>
        </footer>
      </div>
    </div></StockContext.Provider>
  );
}
function Table({ headers, rows }: { headers: string[]; rows: any[][] }) {
  const open = React.useContext(StockContext);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i} onClick={e => {
                if ((e.target as HTMLElement).closest('button:not(.link)')) return;
                const text = e.currentTarget.textContent || '';
                const code = text.match(/\d{6}\.(SH|SZ|BJ)/)?.[0];
                if (code) {
                  const list = Array.from(e.currentTarget.parentElement!.querySelectorAll('tr')).map(row => ({ thscode: row.textContent?.match(/\d{6}\.(SH|SZ|BJ)/)?.[0] || '' })).filter(x => x.thscode);
                  open({ thscode: code },list);
                }
              }}>
                {r.map((v, j) => (
                  <td key={j}>{v ?? '—'}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={headers.length}>
                <div className="empty">暂无记录 · 不使用模拟行情占位</div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
function EquityChart({ curve }: { curve: any[] }) {
  if (!curve?.length) return null;
  const lo = Math.min(...curve.map((x) => x.equity)),
    hi = Math.max(...curve.map((x) => x.equity)),
    range = hi - lo || 1;
  return (
    <div className="equity">
      <span>权益曲线 / 元</span>
      <svg viewBox="0 0 700 180" role="img" aria-label="回测权益曲线">
        <line x1="0" x2="700" y1="160" y2="160" stroke="#253249" />
        <path
          fill="none"
          stroke="#58cbb4"
          strokeWidth="2"
          d={curve
            .map(
              (x, i) =>
                `${i ? 'L' : 'M'} ${(i / Math.max(1, curve.length - 1)) * 700} ${160 - ((x.equity - lo) / range) * 140}`,
            )
            .join(' ')}
        />
      </svg>
      <div className="row">
        <small>
          {curve[0].date} · 最低 {n(lo)}
        </small>
        <small>
          {curve.at(-1).date} · 最高 {n(hi)}
        </small>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
