// Derived from easy-stock 1.7.4, Copyright (c) 2026 jundizhou.
// Changes: explicit Shanghai time, discontinuous sampling paths, truthful volume scale,
// mouse-wheel zoom, drag pan, and bottom-right zoom controls.
import type { KLine } from '../lib/backend';
import { type MouseEvent, useState, useEffect, useRef, useMemo, useCallback } from 'react';

type Props = {
  lines: KLine[];
  pricePrecision?: number;
  symbol?: string;
  state?: 'loading' | 'ready' | 'error' | 'idle';
  mode?: 'intraday' | 'daily';
  periodLabel?: string;
  compact?: boolean;
  timeZone?: string;
  selectedTime?: number;
  onSelectTime?: (time: number) => void;
};

function formatTime(
  value: string,
  mode: 'intraday' | 'daily',
  periodLabel: string,
  timeZone?: string,
) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16);
  if (
    (mode === 'intraday' && periodLabel === '5日') ||
    /^(5|15|30|60)分钟/.test(periodLabel)
  )
    return `${date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', timeZone })} ${date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone })}`;
  if (mode === 'intraday' || /分钟/.test(periodLabel))
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    });
  return date.toLocaleDateString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    timeZone,
  });
}

function formatLongDate(value: string, timeZone?: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16);
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  });
}

function formatVolume(value: number) {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(0)}万`;
  return value.toFixed(0);
}

function formatAmount(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '--';
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(2)}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(2)}万`;
  return value.toFixed(0);
}

function formatSignedPercent(value: number) {
  if (!Number.isFinite(value)) return '--';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function formatAmplitude(value: number) {
  if (!Number.isFinite(value)) return '--';
  return `${value.toFixed(2)}%`;
}

function intradayLimitPercent(symbol = '') {
  const [rawCode, rawMarket] = symbol.toUpperCase().split('.');
  const code = rawCode || '';
  const market = rawMarket || '';
  if (market === 'BJ' || /^(4|8|92)/.test(code)) return 30;
  if (/^(300|301|302|303|688|689)/.test(code)) return 20;
  return 10;
}

export function KLineChart({
  lines,
  symbol,
  state = 'ready',
  mode = 'daily',
  periodLabel = '日K',
  compact = false,
  timeZone,
  pricePrecision = 2,
  selectedTime,
  onSelectTime,
}: Props) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [viewRange, setViewRange] = useState<{ start: number; end: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    origStart: number;
    origEnd: number;
    moved: boolean;
  }>({ active: false, startX: 0, origStart: 0, origEnd: 0, moved: false });

  const sorted = useMemo(
    () =>
      [...lines].sort(
        (a, b) => new Date(a.time).getTime() - new Date(b.time).getTime(),
      ),
    [lines],
  );
  const total = sorted.length;
  const minBars = Math.min(total, 12);

  useEffect(() => {
    setViewRange(null);
    setHoveredIndex(null);
  }, [symbol, mode, periodLabel]);

  const effectiveRange = useMemo(() => {
    if (!total) return { start: 0, end: 0 };
    if (!viewRange) return { start: 0, end: total };
    const span = Math.max(minBars, Math.min(total, viewRange.end - viewRange.start));
    const start = Math.max(0, Math.min(total - span, viewRange.start));
    return { start, end: start + span };
  }, [viewRange, total, minBars]);

  const { start: viewStart, end: viewEnd } = effectiveRange;
  const visible = useMemo(
    () => sorted.slice(viewStart, viewEnd),
    [sorted, viewStart, viewEnd],
  );
  const isZoomed = total > minBars && (viewStart > 0 || viewEnd < total);

  useEffect(() => {
    if (selectedTime === undefined || !total) return;
    let best = 0;
    for (let i = 1; i < total; i++) {
      if (
        Math.abs(Date.parse(sorted[i].time) - selectedTime) <
        Math.abs(Date.parse(sorted[best].time) - selectedTime)
      ) {
        best = i;
      }
    }
    if (viewRange && (best < viewRange.start || best >= viewRange.end)) {
      const span = Math.max(minBars, Math.min(total, viewRange.end - viewRange.start));
      const nextStart = Math.max(0, Math.min(total - span, best - Math.floor(span / 2)));
      setViewRange({ start: nextStart, end: nextStart + span });
      setHoveredIndex(best - nextStart);
    } else {
      setHoveredIndex(best - viewStart);
    }
  }, [selectedTime, total]);

  const zoomBy = useCallback(
    (factor: number, anchorRatio = 0.5) => {
      if (total <= minBars) return;
      setViewRange((prev) => {
        const curStart = prev ? Math.max(0, Math.min(total - minBars, prev.start)) : 0;
        const curEnd = prev ? Math.max(curStart + minBars, Math.min(total, prev.end)) : total;
        const curSpan = curEnd - curStart;
        const nextSpan = Math.max(minBars, Math.min(total, Math.round(curSpan * factor)));
        if (nextSpan === curSpan && factor < 1 && curSpan > minBars) {
          const shrink = Math.max(minBars, curSpan - 2);
          const anchor = curStart + anchorRatio * curSpan;
          const s = Math.max(0, Math.min(total - shrink, Math.round(anchor - anchorRatio * shrink)));
          return { start: s, end: s + shrink };
        }
        if (nextSpan >= total) return null;
        const anchor = curStart + anchorRatio * curSpan;
        const nextStart = Math.max(
          0,
          Math.min(total - nextSpan, Math.round(anchor - anchorRatio * nextSpan)),
        );
        return { start: nextStart, end: nextStart + nextSpan };
      });
    },
    [total, minBars],
  );

  const panBy = useCallback(
    (delta: number) => {
      setViewRange((prev) => {
        if (!prev) return null;
        const span = Math.max(minBars, Math.min(total, prev.end - prev.start));
        const nextStart = Math.max(0, Math.min(total - span, prev.start + delta));
        return { start: nextStart, end: nextStart + span };
      });
    },
    [total, minBars],
  );

  const resetZoom = useCallback(() => setViewRange(null), []);

  const width = compact ? 540 : 960;
  const height = compact ? 350 : 430;
  const left = compact ? 58 : 68;
  const right = compact ? 68 : 84;
  const plotWidth = width - left - right;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || total <= minBars) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      let ratio = 0.5;
      const svg = svgRef.current;
      if (svg) {
        const rect = svg.getBoundingClientRect();
        if (rect.width > 0) {
          const leftPx = (left / width) * rect.width;
          const plotPx = (plotWidth / width) * rect.width;
          ratio = Math.max(0, Math.min(1, (e.clientX - rect.left - leftPx) / Math.max(1, plotPx)));
        }
      }
      zoomBy(e.deltaY < 0 ? 0.8 : 1.25, ratio);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [total, minBars, zoomBy, left, width, plotWidth]);

  if (state === 'loading')
    return (
      <div className="kline-chart-placeholder">正在加载{periodLabel}数据…</div>
    );
  if (!visible.length)
    return (
      <div className="kline-chart-placeholder">
        {state === 'error'
          ? `${periodLabel}数据暂不可用，请稍后重试。`
          : `暂无${periodLabel}数据。`}
      </div>
    );

  const chartTop = 20;
  const chartBottom = height - 114;
  const volumeTop = height - 92;
  const volumeBottom = height - 42;
  const minPrice = Math.min(...visible.map((line) => line.low));
  const maxPrice = Math.max(...visible.map((line) => line.high));

  const suppliedPreviousClose = sorted.find(
    (line) => line.previous_close != null && line.previous_close > 0,
  )?.previous_close;
  const referencePrice =
    mode === 'intraday' && suppliedPreviousClose && suppliedPreviousClose > 0
      ? suppliedPreviousClose
      : visible[0].close > 0
        ? visible[0].close
        : Math.max(minPrice, 0.01);
  const percentChange = (value: number) =>
    ((value - referencePrice) / referencePrice) * 100;
  const intradayMaxAbs = Math.max(
    ...visible.flatMap((line) => [
      Math.abs(percentChange(line.high)),
      Math.abs(percentChange(line.low)),
    ]),
    0.5,
  );
  const percentRange =
    mode === 'intraday'
      ? Math.max(
          Math.min(intradayLimitPercent(symbol), Math.ceil(intradayMaxAbs * 1.15 * 2) / 2 || intradayLimitPercent(symbol)),
          Math.min(intradayLimitPercent(symbol), isZoomed ? intradayMaxAbs * 1.12 : intradayLimitPercent(symbol)),
        )
      : Math.max(
          5,
          Math.ceil(
            (Math.max(
              ...visible.flatMap((line) => [
                Math.abs(percentChange(line.high)),
                Math.abs(percentChange(line.low)),
              ]),
              1,
            ) *
              1.08) /
              5,
          ) * 5,
        );
  const maxVolume = Math.max(...visible.map((line) => line.volume), 1);
  const volumeReference = maxVolume;
  const step = plotWidth / visible.length;
  const bodyWidth = Math.max(2, Math.min(12, step * 0.64));
  const dailyPad = Math.max(((maxPrice - minPrice) / referencePrice) * 100 * 0.1, 0.5);
  const lower = mode === 'daily' ? percentChange(minPrice) - dailyPad : -percentRange;
  const upper = mode === 'daily' ? percentChange(maxPrice) + dailyPad : percentRange;
  const percentY = (value: number) => {
    const bounded = Math.max(lower, Math.min(upper, value));
    return (
      chartTop +
      ((upper - bounded) / (upper - lower)) * (chartBottom - chartTop)
    );
  };
  const priceY = (value: number) => percentY(percentChange(value));
  const volumeY = (value: number) =>
    volumeBottom -
    Math.min(value / volumeReference, 1) * (volumeBottom - volumeTop);
  const percentTicks = Array.from(
    { length: 7 },
    (_, index) => upper - ((upper - lower) * index) / 6,
  );
  const labelIndexes =
    visible.length <= 5
      ? visible.map((_, index) => index)
      : [0, Math.floor((visible.length - 1) / 2), visible.length - 1];
  const dayKey = (value: string) => value.slice(0, 10);
  const intradayBaselines: Array<number | null> = [];
  let currentDay = '';
  let previousClose: number | null = null;
  let currentDayBaseline = referencePrice;
  for (const line of sorted) {
    const key = dayKey(line.time);
    if (key !== currentDay) {
      if (currentDay && previousClose && previousClose > 0)
        currentDayBaseline = previousClose;
      currentDay = key;
    }
    intradayBaselines.push(currentDayBaseline);
    previousClose = line.close;
  }
  const barBasePrice = (localIndex: number) => {
    const gIdx = viewStart + localIndex;
    if (mode === 'intraday') return intradayBaselines[gIdx] || referencePrice;
    return gIdx > 0 && sorted[gIdx - 1].close > 0
      ? sorted[gIdx - 1].close
      : referencePrice;
  };
  const barChangePercent = (localIndex: number) => {
    const gIdx = viewStart + localIndex;
    const line = visible[localIndex];
    const base = barBasePrice(localIndex);
    if (base > 0 && (mode === 'intraday' || gIdx > 0))
      return ((line.close - base) / base) * 100;
    return line.change_percent != null && Number.isFinite(line.change_percent)
      ? line.change_percent
      : percentChange(line.close);
  };
  const safeHoveredIndex =
    hoveredIndex != null && hoveredIndex >= 0 && hoveredIndex < visible.length
      ? hoveredIndex
      : null;
  const hoveredLine = safeHoveredIndex == null ? null : visible[safeHoveredIndex];
  const hoveredGlobal = safeHoveredIndex == null ? null : viewStart + safeHoveredIndex;
  const hoveredPrevious =
    hoveredGlobal != null && hoveredGlobal > 0 ? sorted[hoveredGlobal - 1] : null;
  const hoveredBase =
    safeHoveredIndex != null
      ? barBasePrice(safeHoveredIndex)
      : hoveredPrevious?.close || referencePrice;
  const dailyChangePercent = (localIndex: number) => {
    const gIdx = viewStart + localIndex;
    const line = visible[localIndex];
    if (gIdx > 0 && sorted[gIdx - 1].close > 0)
      return (
        ((line.close - sorted[gIdx - 1].close) / sorted[gIdx - 1].close) * 100
      );
    return line.change_percent != null && Number.isFinite(line.change_percent)
      ? line.change_percent
      : NaN;
  };
  const hoveredChange =
    hoveredLine && safeHoveredIndex != null
      ? mode === 'daily'
        ? dailyChangePercent(safeHoveredIndex)
        : barChangePercent(safeHoveredIndex)
      : NaN;
  const hoveredAmplitude =
    hoveredLine && hoveredBase > 0
      ? ((hoveredLine.high - hoveredLine.low) / hoveredBase) * 100
      : NaN;
  const hoveredX =
    safeHoveredIndex == null ? null : left + safeHoveredIndex * step + step / 2;
  const hoveredY = hoveredLine ? priceY(hoveredLine.close) : null;

  const handleChartDown = (event: MouseEvent<SVGRectElement>) => {
    if (!isZoomed) return;
    dragRef.current = {
      active: true,
      startX: event.clientX,
      origStart: viewStart,
      origEnd: viewEnd,
      moved: false,
    };
  };

  const handleChartUp = () => {
    dragRef.current.active = false;
  };

  const handleChartMove = (event: MouseEvent<SVGRectElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width) return;
    if (dragRef.current.active && isZoomed) {
      const dx = event.clientX - dragRef.current.startX;
      if (Math.abs(dx) > 4) dragRef.current.moved = true;
      const span = dragRef.current.origEnd - dragRef.current.origStart;
      const barPx = bounds.width / Math.max(1, span);
      const shiftBars = Math.round(-dx / Math.max(1, barPx));
      const nextStart = Math.max(
        0,
        Math.min(total - span, dragRef.current.origStart + shiftBars),
      );
      setViewRange({ start: nextStart, end: nextStart + span });
      return;
    }
    const plotX =
      left + ((event.clientX - bounds.left) / bounds.width) * plotWidth;
    setHoveredIndex(
      Math.max(
        0,
        Math.min(visible.length - 1, Math.floor((plotX - left) / step)),
      ),
    );
  };

  const startsSegment = (index: number) =>
    index === 0 ||
    new Date(visible[index].time).getTime() -
      new Date(visible[index - 1].time).getTime() >
      90000;
  const linePath = visible
    .map((line, index) => {
      const x = left + index * step + step / 2;
      return `${startsSegment(index) ? 'M' : 'L'} ${x.toFixed(2)} ${priceY(line.close).toFixed(2)}`;
    })
    .join(' ');
  const hasRealAvg = mode === 'intraday' && visible.some((l) => l.avg_price != null && l.avg_price > 0);
  const canZoomIn = total > minBars && visible.length > minBars;
  const canZoomOut = isZoomed;

  return (
    <div
      ref={wrapRef}
      className={`kline-chart-wrap ${mode === 'intraday' ? 'intraday-chart' : 'daily-chart'} ${isZoomed ? 'is-zoomed' : ''}`}
      data-zoom-visible={visible.length}
      data-zoom-total={total}
    >
      <svg
        ref={svgRef}
        className="kline-chart"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${periodLabel}价格、涨跌幅和成交量图`}
      >
        {percentTicks.map((tick) => {
          const y = percentY(tick);
          const price = referencePrice * (1 + tick / 100);
          const isZero = Math.abs(tick) < 0.001;
          const percentLabel = `${tick > 0 ? '+' : ''}${tick.toFixed(tick % 1 === 0 ? 0 : 1)}%`;
          return (
            <g key={tick}>
              <line
                className={`kline-grid ${isZero ? 'kline-zero-grid' : ''}`}
                x1={left}
                x2={width - right}
                y1={y}
                y2={y}
              />
              <text
                className="kline-percent-axis-label"
                x={left - 9}
                y={y + 4}
                textAnchor="end"
              >
                {percentLabel}
              </text>
              <text
                className="kline-axis-label"
                x={width - right + 9}
                y={y + 4}
              >
                {price.toFixed(pricePrecision)}
              </text>
            </g>
          );
        })}
        <line
          className="kline-divider"
          x1={left}
          x2={width - right}
          y1={volumeTop - 12}
          y2={volumeTop - 12}
        />
        {mode === 'intraday' ? (
          <>
            <path className="kline-close-line" d={linePath} />
            {visible.length > 1 && (
              <path
                className="kline-average-line"
                d={visible
                  .map((line, index) => {
                    let avgVal: number;
                    if (hasRealAvg && line.avg_price != null && line.avg_price > 0) {
                      avgVal = line.avg_price;
                    } else {
                      let start = Math.max(0, index - 19);
                      for (let j = index; j > start; j--)
                        if (startsSegment(j)) {
                          start = j;
                          break;
                        }
                      avgVal =
                        visible
                          .slice(start, index + 1)
                          .reduce((sum, item) => sum + item.close, 0) /
                        (index - start + 1);
                    }
                    const x = left + index * step + step / 2;
                    return `${startsSegment(index) ? 'M' : 'L'} ${x.toFixed(2)} ${priceY(avgVal).toFixed(2)}`;
                  })
                  .join(' ')}
              />
            )}
            {visible.map((line, index) => {
              const x = left + index * step + step / 2;
              const barTop = volumeY(line.volume);
              const change = barChangePercent(index);
              const prevClosePt = index > 0 ? visible[index - 1].close : line.open;
              return (
                <g
                  key={`${line.time}-${index}`}
                  className={
                    line.close >= prevClosePt ? 'kline-up' : 'kline-down'
                  }
                >
                  <title>{`${formatLongDate(line.time, timeZone)} 收 ${line.close.toFixed(pricePrecision)}（${change >= 0 ? '+' : ''}${change.toFixed(2)}%）成交量 ${formatVolume(line.volume)}`}</title>
                  {visible.length <= 80 && (
                    <circle
                      className="kline-close-point"
                      cx={x}
                      cy={priceY(line.close)}
                      r={Math.max(1.5, Math.min(3, step / 3))}
                    />
                  )}
                  <rect
                    className="kline-volume"
                    x={x - bodyWidth / 2}
                    y={barTop}
                    width={bodyWidth}
                    height={Math.max(0, volumeBottom - barTop)}
                  />
                </g>
              );
            })}
          </>
        ) : (
          visible.map((line, index) => {
            const x = left + index * step + step / 2;
            const rising = line.close >= line.open;
            const bodyTop = priceY(Math.max(line.open, line.close));
            const bodyBottom = priceY(Math.min(line.open, line.close));
            const barTop = volumeY(line.volume);
            const change = barChangePercent(index);
            return (
              <g
                className={rising ? 'kline-up' : 'kline-down'}
                key={`${line.time}-${index}`}
              >
                <title>{`${formatLongDate(line.time, timeZone)} 开 ${line.open.toFixed(pricePrecision)} 高 ${line.high.toFixed(pricePrecision)} 低 ${line.low.toFixed(pricePrecision)} 收 ${line.close.toFixed(pricePrecision)}（${change >= 0 ? '+' : ''}${change.toFixed(2)}%）成交量 ${formatVolume(line.volume)}`}</title>
                <line
                  className="kline-wick"
                  x1={x}
                  x2={x}
                  y1={priceY(line.high)}
                  y2={priceY(line.low)}
                />
                <rect
                  className="kline-body"
                  x={x - bodyWidth / 2}
                  y={bodyTop}
                  width={bodyWidth}
                  height={Math.max(bodyBottom - bodyTop, 1.5)}
                />
                <rect
                  className="kline-volume"
                  x={x - bodyWidth / 2}
                  y={barTop}
                  width={bodyWidth}
                  height={Math.max(0, volumeBottom - barTop)}
                />
              </g>
            );
          })
        )}
        {labelIndexes.map((index) => {
          const line = visible[index];
          const x = left + index * step + step / 2;
          return (
            <text
              className="kline-date-label"
              x={x}
              y={height - 15}
              textAnchor={
                index === 0
                  ? 'start'
                  : index === visible.length - 1
                    ? 'end'
                    : 'middle'
              }
              key={`${line.time}-${index}`}
            >
              {formatTime(line.time, mode, periodLabel, timeZone)}
            </text>
          );
        })}
        {hoveredX != null && hoveredY != null && (
          <>
            <line
              className="kline-crosshair"
              x1={hoveredX}
              x2={hoveredX}
              y1={chartTop}
              y2={volumeBottom}
            />
            <line
              className="kline-crosshair kline-crosshair-horizontal"
              x1={left}
              x2={width - right}
              y1={hoveredY}
              y2={hoveredY}
            />
            <circle
              className="kline-crosshair-point"
              cx={hoveredX}
              cy={hoveredY}
              r="4"
            />
          </>
        )}
        <rect
          className="kline-hover-layer"
          x={left}
          y={chartTop}
          width={plotWidth}
          height={volumeBottom - chartTop}
          style={{ cursor: isZoomed ? 'grab' : 'crosshair' }}
          onMouseDown={handleChartDown}
          onMouseUp={handleChartUp}
          onMouseMove={handleChartMove}
          onMouseLeave={() => {
            dragRef.current.active = false;
            if (selectedTime === undefined) setHoveredIndex(null);
          }}
          onDoubleClick={() => resetZoom()}
          onClick={() => {
            if (dragRef.current.moved) {
              dragRef.current.moved = false;
              return;
            }
            if (hoveredLine) onSelectTime?.(Date.parse(hoveredLine.time));
          }}
          aria-label="悬浮查看行情明细，滚轮缩放K线"
        />
      </svg>

      {hoveredLine && (
        <div
          className={`kline-hover-card ${mode === 'intraday' ? 'right' : 'left'}`}
        >
          <strong>
            {mode === 'intraday' || /分钟/.test(periodLabel)
              ? formatLongDate(hoveredLine.time, timeZone)
              : formatTime(hoveredLine.time, mode, periodLabel, timeZone)}
          </strong>
          <div>
            <span>开盘</span>
            <b>{hoveredLine.open.toFixed(pricePrecision)}</b>
          </div>
          <div>
            <span>收盘</span>
            <b
              className={hoveredLine.close >= hoveredLine.open ? 'up' : 'down'}
            >
              {hoveredLine.close.toFixed(pricePrecision)}
            </b>
          </div>
          <div>
            <span>最高</span>
            <b className="up">{hoveredLine.high.toFixed(pricePrecision)}</b>
          </div>
          <div>
            <span>最低</span>
            <b className="down">{hoveredLine.low.toFixed(pricePrecision)}</b>
          </div>
          <div>
            <span>涨跌幅</span>
            <b
              className={
                hoveredChange >= 0 ? 'up' : hoveredChange < 0 ? 'down' : ''
              }
            >
              {formatSignedPercent(hoveredChange)}
            </b>
          </div>
          <div>
            <span>振幅</span>
            <b>{formatAmplitude(hoveredAmplitude)}</b>
          </div>
          <div>
            <span>成交量</span>
            <b>{formatVolume(hoveredLine.volume)}</b>
          </div>
          <div>
            <span>成交额</span>
            <b>{formatAmount(hoveredLine.amount)}</b>
          </div>
          <div>
            <span>换手率</span>
            <b>
              {hoveredLine.turnover_rate != null &&
              Number.isFinite(hoveredLine.turnover_rate)
                ? `${hoveredLine.turnover_rate.toFixed(2)}%`
                : '--'}
            </b>
          </div>
        </div>
      )}
      <div className="kline-chart-footer">
        <div className="kline-chart-legend">
          <span className="zero-dot" />
          0%基准：{referencePrice.toFixed(pricePrecision)}
          {mode === 'intraday' && (
            <span className="limit-note">±{percentRange.toFixed(percentRange % 1 === 0 ? 0 : 1)}%</span>
          )}{' '}
          <span className="volume-note">
            左涨跌幅 · 右价格 · 柱为量 · 滚轮缩放
          </span>
          {mode === 'intraday' && (
            <>
              <span className="close-dot" />
              分时 <span className="average-dot" />
              {hasRealAvg ? '均价' : '20均'}
            </>
          )}
        </div>
        <div
          className="kline-zoom-controls"
          role="group"
          aria-label="K线缩放控制"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="kline-zoom-icon" title="支持鼠标滚轮缩放，缩放后可拖拽左右平移">
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              <circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <line x1="10.6" y1="10.6" x2="14.2" y2="14.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </span>
          {isZoomed && (
            <button
              type="button"
              aria-label="K线向左平移"
              title="向左平移"
              disabled={viewStart <= 0}
              onClick={() => panBy(-Math.max(3, Math.floor(visible.length / 4)))}
            >
              ‹
            </button>
          )}
          <button
            type="button"
            aria-label="缩小K线"
            title="缩小（向下滚轮）"
            disabled={!canZoomOut}
            onClick={() => zoomBy(1.3, 0.5)}
          >
            －
          </button>
          <button
            type="button"
            aria-label="放大K线"
            title="放大（向上滚轮）"
            disabled={!canZoomIn}
            onClick={() => zoomBy(0.75, 0.5)}
          >
            ＋
          </button>
          {isZoomed && (
            <button
              type="button"
              aria-label="K线向右平移"
              title="向右平移"
              disabled={viewEnd >= total}
              onClick={() => panBy(Math.max(3, Math.floor(visible.length / 4)))}
            >
              ›
            </button>
          )}
          <button
            type="button"
            className="kline-zoom-reset"
            aria-label="重置K线缩放"
            title="重置缩放（双击图表）"
            disabled={!isZoomed}
            onClick={resetZoom}
          >
            {isZoomed ? `${visible.length}/${total}` : '100%'}
          </button>
        </div>
      </div>
    </div>
  );
}
