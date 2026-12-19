import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
	BackendConfig,
	DiaryDayDocument,
	DiaryDayIndexItem,
	DiaryDayView,
	DiaryLadderByDate,
	KLine,
	LimitUpLadderStock,
	MarketResearchItem,
	NewsItem,
} from '../lib/backend';
import { requestJSON } from '../lib/backend';
import { safeResearchURL } from '../lib/stock-research';
import { latestTradingDayKLines } from '../lib/kline';
import { KLineChart } from './KLineChart';
import { KLINE_PERIODS, type KLinePeriodKey } from './StockKLineModal';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';
type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
type DiaryView = 'daily' | 'by-theme';

// 复盘日记右侧 K 线面板只保留三个高频周期（分时 / 日 / 周）。
const DIARY_KLINE_PERIODS = KLINE_PERIODS.filter((period) => period.key === 'intraday' || period.key === 'day' || period.key === 'week');

type Props = {
	config: BackendConfig | null;
	refreshKey: number;
};

export function MyReviewDiary({ config, refreshKey }: Props) {
	const [view, setView] = useState<DiaryView>('daily');
	const [tradeDate, setTradeDate] = useState<string>(() => localToday());
	const [doc, setDoc] = useState<DiaryDayDocument>(() => emptyDiaryDocument());
	const [docState, setDocState] = useState<LoadState>('idle');
	const [docError, setDocError] = useState('');
	const [docExists, setDocExists] = useState(false);
	const [docUpdatedAt, setDocUpdatedAt] = useState<string | null>(null);
	const [saveState, setSaveState] = useState<SaveState>('idle');
	const [saveError, setSaveError] = useState('');
	const [dates, setDates] = useState<DiaryDayIndexItem[]>([]);
	const [ladder, setLadder] = useState<DiaryLadderByDate | null>(null);
	const [ladderState, setLadderState] = useState<LoadState>('idle');
	const [ladderError, setLadderError] = useState('');
	// 交易日历：按年缓存，用于日历灰显非交易日、默认落到最近交易日。
	const [tradingDaysByYear, setTradingDaysByYear] = useState<Record<number, string[]>>({});
	const [latestTradingDay, setLatestTradingDay] = useState('');
	const [selectedStock, setSelectedStock] = useState<LimitUpLadderStock | null>(null);
	const [selectedPeriod, setSelectedPeriod] = useState<KLinePeriodKey>('day');
	const [klineLines, setKlineLines] = useState<KLine[]>([]);
	const [klineState, setKlineState] = useState<LoadState>('idle');
	const [klineError, setKlineError] = useState('');
	// 选中个股的公告与相关消息：随 K 线面板展示，按 symbol 缓存避免反复搜索。
	const [stockAnnouncements, setStockAnnouncements] = useState<MarketResearchItem[]>([]);
	const [announcementState, setAnnouncementState] = useState<LoadState>('idle');
	const [stockNews, setStockNews] = useState<NewsItem[]>([]);
	const [newsState, setNewsState] = useState<LoadState>('idle');

	const docRef = useRef(doc);
	docRef.current = doc;
	const dateRef = useRef(tradeDate);
	dateRef.current = tradeDate;
	const saveTimer = useRef<number | null>(null);
	const pendingSave = useRef(false);
	const klineCache = useRef(new Map<string, KLine[]>());
	const newsCache = useRef(new Map<string, { news: NewsItem[]; announcements: MarketResearchItem[] }>());
	const calendarYearsRequested = useRef<Set<number>>(new Set());
	const dateSnapDone = useRef(false);

	const putDocument = useCallback(async (configValue: BackendConfig, date: string, payload: DiaryDayDocument) => {
		const result = await requestJSON<{ data: DiaryDayView }>(configValue, `/api/v1/diary/days/${date}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload),
		});
		return result.data || null;
	}, []);

	const saveNow = useCallback(async () => {
		if (!config || !pendingSave.current) return;
		const date = dateRef.current;
		const payload = docRef.current;
		if (saveTimer.current !== null) {
			window.clearTimeout(saveTimer.current);
			saveTimer.current = null;
		}
		pendingSave.current = false;
		setSaveState('saving');
		try {
			const view = await putDocument(config, date, payload);
			// 保存期间可能又出现新的编辑：只在没有新改动时收敛为"已保存"。
			if (dateRef.current === date && !pendingSave.current) {
				setSaveState('saved');
				setSaveError('');
				setDocUpdatedAt(view?.updated_at || null);
				setDocExists(true);
				setDates((current) => {
					if (current.some((item) => item.trade_date === date)) return current;
					return [{ trade_date: date, updated_at: view?.updated_at || new Date().toISOString() }, ...current].sort((a, b) => b.trade_date.localeCompare(a.trade_date));
				});
			} else {
				setSaveState('dirty');
			}
		} catch (error) {
			pendingSave.current = true;
			setSaveState('error');
			setSaveError(error instanceof Error ? error.message : '保存失败，请重试');
		}
	}, [config, putDocument]);

	const scheduleSave = useCallback(() => {
		if (!config) return;
		pendingSave.current = true;
		setSaveState('dirty');
		if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
		saveTimer.current = window.setTimeout(() => { void saveNow(); }, 800);
	}, [config, saveNow]);

	const updateDoc = useCallback((patch: Partial<DiaryDayDocument>) => {
		setDoc((current) => ({ ...current, ...patch }));
		scheduleSave();
	}, [scheduleSave]);

	const updateLevelNote = useCallback((level: number, note: string) => {
		setDoc((current) => ({ ...current, level_notes: { ...current.level_notes, [String(level)]: note } }));
		scheduleSave();
	}, [scheduleSave]);

	const updateStockNote = useCallback((symbol: string, note: string) => {
		setDoc((current) => ({ ...current, stock_notes: { ...current.stock_notes, [symbol]: note } }));
		scheduleSave();
	}, [scheduleSave]);

	const loadDates = useCallback(async () => {
		if (!config) return;
		try {
			const result = await requestJSON<{ data: DiaryDayIndexItem[] }>(config, '/api/v1/diary/days?limit=180');
			setDates((result.data || []).slice().sort((a, b) => b.trade_date.localeCompare(a.trade_date)));
		} catch { /* 日期索引失败不阻塞主流程，日期仍可手动输入 */ }
	}, [config]);

	const ensureTradingDays = useCallback((year: number) => {
		if (!config || calendarYearsRequested.current.has(year)) return;
		calendarYearsRequested.current.add(year);
		requestJSON<{ data: { year: number; trading_days: string[]; latest_trading_day: string } }>(config, `/api/v1/calendar/trading-days?year=${year}`)
			.then((payload) => {
				const data = payload.data;
				setTradingDaysByYear((current) => ({ ...current, [data.year]: data.trading_days || [] }));
				if (data.latest_trading_day) setLatestTradingDay(data.latest_trading_day);
			})
			.catch(() => { calendarYearsRequested.current.delete(year); /* 失败时按周末灰显兜底 */ });
	}, [config]);

	useEffect(() => {
		if (config) ensureTradingDays(Number(localToday().slice(0, 4)));
	}, [config, ensureTradingDays]);

	// 打开日记时若当天不是交易日（周末/节假日），默认落到最近一个交易日。
	useEffect(() => {
		if (dateSnapDone.current) return;
		const today = localToday();
		const days = tradingDaysByYear[Number(today.slice(0, 4))];
		if (!days) return;
		dateSnapDone.current = true;
		if (days.includes(today)) return;
		if (latestTradingDay) setTradeDate(latestTradingDay);
	}, [tradingDaysByYear, latestTradingDay]);

	const loadDocument = useCallback(async (date: string) => {
		if (!config) return;
		setDocState('loading');
		setDocError('');
		try {
			const result = await requestJSON<{ data: DiaryDayView }>(config, `/api/v1/diary/days/${date}`);
			// 快速切换日期时丢弃过期响应：只接受仍与当前选中日期一致的结果。
			if (dateRef.current !== date) return;
			const view = result.data;
			setDoc({ ...emptyDiaryDocument(), ...(view?.content || {}) });
			setDocExists(Boolean(view?.exists));
			setDocUpdatedAt(view?.updated_at || null);
			setDocState('ready');
			setSaveState('idle');
			setSaveError('');
		} catch (error) {
			if (dateRef.current !== date) return;
			setDocState('error');
			setDocError(error instanceof Error ? error.message : '日记加载失败');
		}
	}, [config]);

	const loadLadder = useCallback(async (date: string) => {
		if (!config) return;
		setLadderState('loading');
		setLadderError('');
		try {
			const result = await requestJSON<{ data: DiaryLadderByDate }>(config, `/api/v1/short-term/limit-up-ladder?trade_date=${encodeURIComponent(date)}`);
			if (dateRef.current !== date) return;
			setLadder(result.data || null);
			setLadderState('ready');
		} catch (error) {
			if (dateRef.current !== date) return;
			setLadder(null);
			setLadderState('error');
			setLadderError(error instanceof Error ? error.message : '连板数据加载失败');
		}
	}, [config]);

	useEffect(() => {
		void loadDates();
	}, [loadDates, refreshKey]);

	useEffect(() => {
		// 切换日期前把未保存的修改落到旧日期，避免快速翻日期丢字。
		if (pendingSave.current && config) void saveNow();
		setSelectedStock(null);
		setKlineLines([]);
		setKlineState('idle');
		void loadDocument(tradeDate);
		void loadLadder(tradeDate);
	}, [tradeDate, config, refreshKey, loadDocument, loadLadder, saveNow]);

	useEffect(() => {
		return () => {
			if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
		};
	}, []);

	useEffect(() => {
		if (!selectedStock || !config) return;
		const period = DIARY_KLINE_PERIODS.find((item) => item.key === selectedPeriod) || DIARY_KLINE_PERIODS[1];
		const cacheKey = `${selectedStock.symbol}:${period.key}`;
		const cached = klineCache.current.get(cacheKey);
		if (cached) {
			setKlineLines(cached);
			setKlineState('ready');
			setKlineError('');
			return;
		}
		let cancelled = false;
		setKlineLines([]);
		setKlineState('loading');
		setKlineError('');
		requestJSON<{ data: KLine[] }>(config, `/api/v1/quotes/kline?symbol=${encodeURIComponent(selectedStock.symbol)}&period=${encodeURIComponent(period.apiPeriod)}&limit=${period.limit}`)
			.then((payload) => {
				if (cancelled) return;
				const lines = period.key === 'intraday' ? latestTradingDayKLines(payload.data || []) : payload.data || [];
				klineCache.current.set(cacheKey, lines);
				setKlineLines(lines);
				setKlineState('ready');
			})
			.catch((error) => {
				if (cancelled) return;
				setKlineState('error');
				setKlineError(error instanceof Error ? error.message : `${period.label}数据加载失败`);
			});
		return () => { cancelled = true; };
	}, [config, selectedStock, selectedPeriod]);

	useEffect(() => {
		if (!selectedStock || !config) return;
		const symbol = selectedStock.symbol;
		const cached = newsCache.current.get(symbol);
		if (cached) {
			setStockNews(cached.news);
			setStockAnnouncements(cached.announcements);
			setNewsState('ready');
			setAnnouncementState('ready');
			return;
		}
		let cancelled = false;
		setStockNews([]);
		setStockAnnouncements([]);
		setNewsState('loading');
		setAnnouncementState('loading');
		// 公告：东财按代码过滤，自身兼容 "002088.SZ" 写法。
		requestJSON<{ data: MarketResearchItem[] }>(config, `/api/v1/research/announcements?symbol=${encodeURIComponent(symbol)}&limit=10`)
			.then((payload) => {
				if (cancelled) return;
				const items = payload.data || [];
				const entry = newsCache.current.get(symbol) || { news: [] as NewsItem[], announcements: [] as MarketResearchItem[] };
				entry.announcements = items;
				newsCache.current.set(symbol, entry);
				setStockAnnouncements(items);
				setAnnouncementState('ready');
			})
			.catch(() => { if (!cancelled) setAnnouncementState('error'); });
		// 相关消息：后端按名称/代码搜索并过滤市场榜单类噪音。
		requestJSON<{ data: NewsItem[] }>(config, `/api/v1/stocks/news?symbol=${encodeURIComponent(symbol)}&name=${encodeURIComponent(selectedStock.name)}&limit=8`)
			.then((payload) => {
				if (cancelled) return;
				const items = payload.data || [];
				const entry = newsCache.current.get(symbol) || { news: [] as NewsItem[], announcements: [] as MarketResearchItem[] };
				entry.news = items;
				newsCache.current.set(symbol, entry);
				setStockNews(items);
				setNewsState('ready');
			})
			.catch(() => { if (!cancelled) setNewsState('error'); });
		return () => { cancelled = true; };
	}, [config, selectedStock]);

	const ladderStocks = useMemo(() => ladder?.day?.levels.flatMap((level) => level.stocks.map((stock) => ({ ...stock, level: level.level }))) || [], [ladder]);

	const themeGroups = useMemo(() => {
		const groups = new Map<string, { name: string; stocks: LimitUpLadderStock[] }>();
		for (const stock of ladderStocks) {
			const name = (stock.primary_theme || stock.industry || '').trim() || '未分类';
			const group = groups.get(name) || { name, stocks: [] };
			group.stocks.push(stock);
			groups.set(name, group);
		}
		return [...groups.values()]
			.map((group) => ({ ...group, maxStreak: Math.max(...group.stocks.map((stock) => stock.streak), 0) }))
			.sort((a, b) => b.maxStreak - a.maxStreak || b.stocks.length - a.stocks.length || a.name.localeCompare(b.name));
	}, [ladderStocks]);

	const divergentThemes = (stock: LimitUpLadderStock, primary: string) => {
		const seen = new Set<string>();
		const result: string[] = [];
		for (const candidate of [...(stock.secondary_themes || []), ...(stock.raw_concepts || [])]) {
			const value = candidate.trim();
			if (!value || value === primary || seen.has(value)) continue;
			seen.add(value);
			result.push(value);
		}
		return result;
	};

	const saveIndicator = () => {
		switch (saveState) {
			case 'dirty': return { text: '有未保存修改', tone: 'pending' };
			case 'saving': return { text: '保存中…', tone: 'pending' };
			case 'saved': return { text: docUpdatedAt ? `已保存 ${new Date(docUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false })}` : '已保存', tone: 'ok' };
			case 'error': return { text: saveError || '保存失败', tone: 'error' };
			default: return { text: docExists ? '已保存' : '尚未保存', tone: docExists ? 'ok' : 'idle' };
		}
	};
	const indicator = saveIndicator();

	return (
		<section className="my-diary" aria-label="复盘日记">
			<header className="my-diary-toolbar">
				<div className="my-diary-date-picker">
					<DiaryDatePicker
						tradeDate={tradeDate}
						onSelect={setTradeDate}
						diaryDates={dates}
						tradingDaysByYear={tradingDaysByYear}
						ensureTradingDays={ensureTradingDays}
					/>
					<select
						aria-label="已写日记日期"
						className="my-diary-date-select"
						value={dates.some((item) => item.trade_date === tradeDate) ? tradeDate : ''}
						onChange={(event) => { if (event.target.value) setTradeDate(event.target.value); }}
					>
						<option value="">已写日记（{dates.length}）</option>
						{dates.map((item) => <option key={item.trade_date} value={item.trade_date}>{item.trade_date}</option>)}
					</select>
					<span className={`my-diary-save-state ${indicator.tone}`}>{indicator.text}</span>
				</div>
				<button type="button" className="icon-button" onClick={() => { void loadLadder(tradeDate); void loadDocument(tradeDate); }} aria-label="刷新日记与连板数据">
					<RefreshCw size={16} aria-hidden="true" />
				</button>
			</header>

			<nav className="my-diary-tabs" role="tablist" aria-label="复盘日记视图">
				<button type="button" role="tab" aria-selected={view === 'daily'} className={view === 'daily' ? 'active' : ''} onClick={() => setView('daily')}>每日复盘</button>
				<button type="button" role="tab" aria-selected={view === 'by-theme'} className={view === 'by-theme' ? 'active' : ''} onClick={() => setView('by-theme')}>连板复盘</button>
			</nav>

			{docState === 'error' && <p className="load-notice">{docError} <button type="button" onClick={() => void loadDocument(tradeDate)}>重试</button></p>}

			<div className="my-diary-body">
				<div className="my-diary-main">
					{view === 'daily' ? (
						<>
							<section className="my-diary-field">
								<h3>盘前预判</h3>
								<textarea
									value={doc.premarket}
									onChange={(event) => updateDoc({ premarket: event.target.value })}
									placeholder="竞价观察、隔日计划、仓位思路…"
									rows={6}
								/>
							</section>
							<section className="my-diary-field">
								<h3>盘中随想</h3>
								<textarea
									value={doc.intraday}
									onChange={(event) => updateDoc({ intraday: event.target.value })}
									placeholder="盘面节奏、异动记录、情绪拐点…"
									rows={8}
								/>
							</section>
							<section className="my-diary-field">
								<h3>盘后复盘</h3>
								<div className="my-diary-postmarket">
									<label>
										<span>大盘情绪</span>
										<textarea value={doc.postmarket_emotion} onChange={(event) => updateDoc({ postmarket_emotion: event.target.value })} placeholder="涨跌家数、炸板率、情绪周期位置…" rows={5} />
									</label>
									<label>
										<span>大盘指数</span>
										<textarea value={doc.postmarket_index} onChange={(event) => updateDoc({ postmarket_index: event.target.value })} placeholder="指数表现、量能、关键点位…" rows={5} />
									</label>
									<label>
										<span>板块</span>
										<textarea value={doc.postmarket_sectors} onChange={(event) => updateDoc({ postmarket_sectors: event.target.value })} placeholder="主线、轮动、明日看点…" rows={5} />
									</label>
								</div>
							</section>
							<section className="my-diary-ladder">
								<header className="my-diary-ladder-heading">
									<h3>连板梯队</h3>
									<p>按连板数分组 · 点击个股名称在右侧看 K 线 · 备注自动保存</p>
								</header>
								<LadderByLevels
									ladder={ladder}
									ladderState={ladderState}
									ladderError={ladderError}
									tradeDate={tradeDate}
									doc={doc}
									onLevelNote={updateLevelNote}
									onStockNote={updateStockNote}
									onSelectStock={setSelectedStock}
									selectedSymbol={selectedStock?.symbol || ''}
									onRetry={() => void loadLadder(tradeDate)}
								/>
							</section>
						</>
					) : (
						<section className="my-diary-ladder">
							<header className="my-diary-ladder-heading">
								<h3>连板复盘 · 按板块</h3>
								<p>{tradeDate} · 按主题材划分，含上板时间、连板数、省份与发散板块</p>
							</header>
							<LadderByTheme
								groups={themeGroups}
								ladder={ladder}
								ladderState={ladderState}
								ladderError={ladderError}
								tradeDate={tradeDate}
								doc={doc}
								onStockNote={updateStockNote}
								onSelectStock={setSelectedStock}
								selectedSymbol={selectedStock?.symbol || ''}
								onRetry={() => void loadLadder(tradeDate)}
								divergentThemes={divergentThemes}
							/>
						</section>
					)}
				</div>

				<aside className="my-diary-kline" aria-label="个股K线">
					{selectedStock ? (
						<>
							<header className="my-diary-kline-heading">
								<h3>{selectedStock.name}<small>{selectedStock.symbol}</small></h3>
								<p>{selectedStock.streak_label || `${selectedStock.streak}板`} · {selectedStock.primary_theme || selectedStock.industry || '—'}{selectedStock.province ? ` · ${selectedStock.province}` : ''}</p>
							</header>
							<div className="kline-period-tabs" role="tablist" aria-label="K线周期">
								{DIARY_KLINE_PERIODS.map((period) => (
									<button key={period.key} type="button" role="tab" aria-selected={period.key === selectedPeriod} className={period.key === selectedPeriod ? 'active' : ''} onClick={() => setSelectedPeriod(period.key)}>{period.label}</button>
								))}
							</div>
							<KLineChart lines={klineLines} symbol={selectedStock.symbol} state={klineState} mode={DIARY_KLINE_PERIODS.find((period) => period.key === selectedPeriod)?.mode || 'daily'} periodLabel={DIARY_KLINE_PERIODS.find((period) => period.key === selectedPeriod)?.label || '日K'} compact />
							{klineState === 'error' && <p className="load-notice"><ShieldAlert size={14} aria-hidden="true" /> {klineError || 'K线数据加载失败'}</p>}
							<div className="my-diary-news">
								<section className="my-diary-news-block">
									<h4>公告</h4>
									{announcementState === 'loading' ? <p className="my-diary-news-hint">公告加载中…</p>
										: announcementState === 'error' ? <p className="my-diary-news-hint">公告加载失败，可点击个股重试</p>
											: stockAnnouncements.length === 0 ? <p className="my-diary-news-hint">暂无公告</p>
												: (
													<ul>
														{stockAnnouncements.map((item) => (
															<li key={item.id}>
																<a href={safeResearchURL(item.url)} target="_blank" rel="noreferrer">{item.title}</a>
																<span>{(item.published_at || '').slice(0, 10)}</span>
															</li>
														))}
													</ul>
												)}
								</section>
								<section className="my-diary-news-block">
									<h4>消息</h4>
									{newsState === 'loading' ? <p className="my-diary-news-hint">消息搜索中…</p>
										: newsState === 'error' ? <p className="my-diary-news-hint">消息加载失败，可点击个股重试</p>
											: stockNews.length === 0 ? <p className="my-diary-news-hint">暂无相关消息</p>
												: (
													<ul>
														{stockNews.map((item, index) => (
															<li key={item.id || `${index}:${item.title}`}>
																<a href={safeResearchURL(item.url)} target="_blank" rel="noreferrer">{item.title}</a>
																<span>{(item.published_at || '').slice(0, 10)}</span>
															</li>
														))}
													</ul>
												)}
								</section>
							</div>
						</>
					) : (
						<div className="my-diary-kline-empty">
							<CalendarDays size={22} aria-hidden="true" />
							<p>点击左侧任意个股名称<br />在右侧查看分时 / 日K / 周K</p>
						</div>
					)}
				</aside>
			</div>
		</section>
	);
}

type LadderSharedProps = {
	ladderState: LoadState;
	ladderError: string;
	tradeDate: string;
	doc: DiaryDayDocument;
	onStockNote: (symbol: string, note: string) => void;
	onSelectStock: (stock: LimitUpLadderStock) => void;
	selectedSymbol: string;
	onRetry: () => void;
};

function LadderNotice({ ladderState, ladderError, ladder, tradeDate, onRetry }: { ladderState: LoadState; ladderError: string; ladder: DiaryLadderByDate | null; tradeDate: string; onRetry: () => void }) {
	if (ladderState === 'loading') return <p className="load-notice">连板数据加载中…</p>;
	if (ladderState === 'error') return <p className="load-notice">{ladderError || '连板数据加载失败'} <button type="button" onClick={onRetry}>重试</button></p>;
	if (ladder && !ladder.available) return <p className="load-notice">{tradeDate} 的连板数据已超出本地留存（约两个月交易日）。</p>;
	if (!ladder?.day?.levels?.length) return <p className="load-notice">{tradeDate} 暂无涨停数据。</p>;
	return null;
}

function LadderByLevels({ ladder, ladderState, ladderError, tradeDate, doc, onLevelNote, onStockNote, onSelectStock, selectedSymbol, onRetry }: LadderSharedProps & {
	ladder: DiaryLadderByDate | null;
	onLevelNote: (level: number, note: string) => void;
}) {
	// LadderNotice 数据正常时返回 null；梯队列表始终渲染，不能用它做提前 return
	// （JSX 元素恒为真值，会把整块渲染短路成"既无提示也无梯队"）。
	return (
		<div className="my-diary-levels">
			<LadderNotice ladderState={ladderState} ladderError={ladderError} ladder={ladder} tradeDate={tradeDate} onRetry={onRetry} />
			{(ladder?.day?.levels || []).map((level) => (
				<div className="my-diary-level" key={level.level}>
					<header className="my-diary-level-heading">
						<strong>{level.label}</strong>
						<span>{level.count} 家</span>
						<input
							className="my-diary-note-input"
							value={doc.level_notes[String(level.level)] || ''}
							onChange={(event) => onLevelNote(level.level, event.target.value)}
							placeholder="节点备注：如 空间板 / 周期高点 / 情绪锚…"
							aria-label={`${level.label} 节点备注`}
						/>
					</header>
					<div className="my-diary-stocks">
						{level.stocks.map((stock) => (
							<DiaryStockRow
								key={stock.symbol}
								stock={stock}
								note={doc.stock_notes[stock.symbol] || ''}
								onNote={(note) => onStockNote(stock.symbol, note)}
								onSelect={() => onSelectStock(stock)}
								selected={selectedSymbol === stock.symbol}
							/>
						))}
					</div>
				</div>
			))}
		</div>
	);
}

function LadderByTheme({ groups, ladderState, ladderError, tradeDate, doc, onStockNote, onSelectStock, selectedSymbol, onRetry, ladder, divergentThemes }: LadderSharedProps & {
	ladder: DiaryLadderByDate | null;
	groups: { name: string; stocks: LimitUpLadderStock[]; maxStreak: number }[];
	divergentThemes: (stock: LimitUpLadderStock, primary: string) => string[];
}) {
	return (
		<div className="my-diary-levels">
			<LadderNotice ladderState={ladderState} ladderError={ladderError} ladder={ladder} tradeDate={tradeDate} onRetry={onRetry} />
			{groups.map((group) => (
				<div className="my-diary-level" key={group.name}>
					<header className="my-diary-level-heading">
						<strong>{group.name}</strong>
						<span>{group.stocks.length} 家 · 最高 {group.maxStreak} 板</span>
					</header>
					<div className="my-diary-stocks">
						{group.stocks.map((stock) => {
							const divergent = divergentThemes(stock, (stock.primary_theme || '').trim());
							return (
								<div className="my-diary-theme-stock" key={`${group.name}:${stock.symbol}`}>
									<DiaryStockRow
										stock={stock}
										note={doc.stock_notes[stock.symbol] || ''}
										onNote={(note) => onStockNote(stock.symbol, note)}
										onSelect={() => onSelectStock(stock)}
										selected={selectedSymbol === stock.symbol}
									/>
									{divergent.length > 0 && <p className="my-diary-divergent">发散：{divergent.slice(0, 8).join(' / ')}{divergent.length > 8 ? ` 等${divergent.length}项` : ''}</p>}
								</div>
							);
						})}
					</div>
				</div>
			))}
		</div>
	);
}

function DiaryStockRow({ stock, note, onNote, onSelect, selected }: {
	stock: LimitUpLadderStock;
	note: string;
	onNote: (note: string) => void;
	onSelect: () => void;
	selected: boolean;
}) {
	return (
		<div className={`my-diary-stock ${selected ? 'selected' : ''}`}>
			<div className="my-diary-stock-main">
				<button type="button" className="my-diary-stock-name" onClick={onSelect} title="查看 K 线">
					{stock.name}
					<small>{stock.symbol}</small>
				</button>
				<span className="my-diary-stock-tags">
					{stock.streak_label && <em className="my-diary-tag streak">{stock.streak_label}</em>}
					{stock.first_limit_time && <em className="my-diary-tag time">上板 {stock.first_limit_time.slice(0, 5)}</em>}
					{stock.province && <em className="my-diary-tag province">{stock.province}</em>}
					{(stock.primary_theme || '').trim() && <em className="my-diary-tag theme">{stock.primary_theme}</em>}
					{stock.limit_regime && <em className="my-diary-tag regime">{stock.limit_regime}</em>}
				</span>
			</div>
			<input
				className="my-diary-note-input"
				value={note}
				onChange={(event) => onNote(event.target.value)}
				placeholder="个股备注…"
				aria-label={`${stock.name} 备注`}
			/>
		</div>
	);
}

function emptyDiaryDocument(): DiaryDayDocument {
	return {
		premarket: '',
		intraday: '',
		postmarket_emotion: '',
		postmarket_index: '',
		postmarket_sectors: '',
		level_notes: {},
		stock_notes: {},
	};
}

function localToday(): string {
	const now = new Date();
	const month = String(now.getMonth() + 1).padStart(2, '0');
	const day = String(now.getDate()).padStart(2, '0');
	return `${now.getFullYear()}-${month}-${day}`;
}

const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

function isWeekendDate(date: string) {
	const weekday = new Date(`${date}T00:00:00`).getDay();
	return weekday === 0 || weekday === 6;
}

// DiaryDatePicker 是复盘日记的自定义日历：非交易日（周末+法定节假日）灰显且
// 不可点击，已写日记的日期带圆点标记。交易日列表来自后端交易日历（按年缓存），
// 列表未到达时先按周末规则兜底灰显。
function DiaryDatePicker({ tradeDate, onSelect, diaryDates, tradingDaysByYear, ensureTradingDays }: {
	tradeDate: string;
	onSelect: (date: string) => void;
	diaryDates: DiaryDayIndexItem[];
	tradingDaysByYear: Record<number, string[]>;
	ensureTradingDays: (year: number) => void;
}) {
	const [open, setOpen] = useState(false);
	const [viewYear, setViewYear] = useState(() => Number(tradeDate.slice(0, 4)));
	const [viewMonth, setViewMonth] = useState(() => Number(tradeDate.slice(5, 7)));
	const wrapRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		ensureTradingDays(viewYear);
	}, [ensureTradingDays, viewYear]);

	useEffect(() => {
		if (!open) return;
		const onDocMouseDown = (event: MouseEvent) => {
			if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
		};
		const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
		document.addEventListener('mousedown', onDocMouseDown);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('mousedown', onDocMouseDown);
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [open]);

	const yearDays = tradingDaysByYear[viewYear];
	const isTrading = (date: string) => (yearDays ? yearDays.includes(date) : !isWeekendDate(date));
	const diarySet = useMemo(() => new Set(diaryDates.map((item) => item.trade_date)), [diaryDates]);

	const monthLabel = `${viewYear}年${String(viewMonth).padStart(2, '0')}月`;
	const firstWeekdayOffset = (new Date(viewYear, viewMonth - 1, 1).getDay() + 6) % 7;
	const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
	const cells: (number | null)[] = [...Array<null>(firstWeekdayOffset).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];

	const shiftMonth = (delta: number) => {
		let year = viewYear;
		let month = viewMonth + delta;
		if (month < 1) { month = 12; year -= 1; }
		if (month > 12) { month = 1; year += 1; }
		setViewYear(year);
		setViewMonth(month);
	};

	const cellDate = (day: number) => `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

	return (
		<div className="my-diary-calendar-wrap" ref={wrapRef}>
			<button
				type="button"
				className="my-diary-date-trigger"
				onClick={() => {
					setViewYear(Number(tradeDate.slice(0, 4)));
					setViewMonth(Number(tradeDate.slice(5, 7)));
					setOpen((current) => !current);
				}}
				aria-expanded={open}
				aria-label="选择复盘日期"
			>
				<CalendarDays size={14} aria-hidden="true" />
				<span>{tradeDate}</span>
			</button>
			{open && (
				<div className="my-diary-calendar" role="dialog" aria-label="复盘日期日历">
					<header className="my-diary-calendar-header">
						<button type="button" onClick={() => shiftMonth(-1)} aria-label="上个月"><ChevronLeft size={16} aria-hidden="true" /></button>
						<strong>{monthLabel}</strong>
						<button type="button" onClick={() => shiftMonth(1)} aria-label="下个月"><ChevronRight size={16} aria-hidden="true" /></button>
					</header>
					<div className="my-diary-calendar-grid my-diary-calendar-weekdays">
						{WEEKDAY_LABELS.map((label) => <span key={label}>{label}</span>)}
					</div>
					<div className="my-diary-calendar-grid">
						{cells.map((day, index) => {
							if (day == null) return <span className="my-diary-calendar-cell blank" key={`blank-${index}`} aria-hidden="true" />;
							const date = cellDate(day);
							if (!isTrading(date)) {
								return <button type="button" key={date} className="my-diary-calendar-cell off" disabled title="非交易日（周末或法定节假日）">{day}</button>;
							}
							const hasDiary = diarySet.has(date);
							return (
								<button
									type="button"
									key={date}
									className={`my-diary-calendar-cell${date === tradeDate ? ' selected' : ''}${hasDiary ? ' has-diary' : ''}`}
									title={hasDiary ? '已写日记' : undefined}
									onClick={() => { onSelect(date); setOpen(false); }}
								>
									{day}
								</button>
							);
						})}
					</div>
					<p className="my-diary-calendar-hint">灰色为非交易日（周末与法定节假日），不可选中</p>
				</div>
			)}
		</div>
	);
}
