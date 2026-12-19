'use strict';
// Financial computations are pure and are tested without connecting to a market.
const shDate = (t) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(t));
function chinaMinute(t) {
  const d = new Date(t + 8 * 3600000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
function session(t) {
  const d = new Date(t + 8 * 3600000),
    m = chinaMinute(t);
  return (
    d.getUTCDay() > 0 &&
    d.getUTCDay() < 6 &&
    ((m >= 570 && m < 690) || (m >= 780 && m <= 900))
  );
}
function finite(n, label, min = 0) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min)
    throw Error(`${label}不合法`);
  return n;
}
function code(s) {
  if (typeof s !== 'string' || !/^\d{6}\.(SH|SZ|BJ)$/.test(s))
    throw Error('请输入完整 A 股代码，如 600519.SH');
  return s;
}
function fees(value, side, config = {}) {
  return (
    Math.max(config.minCommission ?? 5, value * (config.commission ?? 0.0003)) +
    (side === 'sell' ? value * (config.stamp ?? 0.0005) : 0)
  );
}
function validateStrategy(s) {
  if (
    !s ||
    s.version !== 1 ||
    !Array.isArray(s.buy) ||
    !Array.isArray(s.sell) ||
    !s.buy.length ||
    !s.sell.length
  )
    throw Error('策略需 version:1 及非空 buy / sell 条件数组');
  for (const r of [...s.buy, ...s.sell]) {
    if (
      ![
        'above_ma',
        'below_ma',
        'cross_up',
        'cross_down',
        'return_gt',
        'return_lt',
      ].includes(r.op) ||
      !Number.isInteger(r.period) ||
      r.period < 2 ||
      r.period > 250
    )
      throw Error('条件 op 或 period 不合法（2–250）');
    if (r.op.startsWith('return_')) finite(r.value, '收益阈值', -100);
  }
  if (s.buy.length + s.sell.length > 30) throw Error('最多 30 个条件');
  return s;
}
function signal(prefix, rules) {
  const i = prefix.length - 1,
    c = prefix[i].close_price;
  return rules.every((r) => {
    const p = r.period;
    if (i < p) return false;
    const ma =
        prefix.slice(i - p + 1, i + 1).reduce((a, b) => a + b.close_price, 0) /
        p,
      old = prefix.slice(i - p, i).reduce((a, b) => a + b.close_price, 0) / p,
      prev = prefix[i - 1].close_price;
    switch (r.op) {
      case 'above_ma':
        return c > ma;
      case 'below_ma':
        return c < ma;
      case 'cross_up':
        return c > ma && prev <= old;
      case 'cross_down':
        return c < ma && prev >= old;
      case 'return_gt':
        return (c / prefix[i - p].close_price - 1) * 100 > r.value;
      case 'return_lt':
        return (c / prefix[i - p].close_price - 1) * 100 < r.value;
      default:
        return false;
    }
  });
}
function validateBars(input) {
  if (!Array.isArray(input)) throw Error('K 线应为数组');
  const bars = [...input].sort((a, b) => a.date_ms - b.date_ms);
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    finite(b.date_ms, '日期', 1);
    for (const k of ['open_price', 'high_price', 'low_price', 'close_price'])
      finite(b[k], k, 0.00001);
    finite(b.volume, '成交量');
    if (
      b.low_price > Math.min(b.open_price, b.close_price) ||
      b.high_price < Math.max(b.open_price, b.close_price) ||
      b.low_price > b.high_price
    )
      throw Error('OHLC 不一致');
    if (i && shDate(b.date_ms) === shDate(bars[i - 1].date_ms))
      throw Error('重复交易日');
  }
  return bars;
}
function backtest(input, strategy, options = {}) {
  const s = validateStrategy(strategy),
    bars = validateBars(input),
    initial = finite(options.initial ?? 100000, '初始资金', 1000),
    commission = finite(options.commission ?? 0.0003, '佣金'),
    stamp = finite(options.stamp ?? 0.0005, '印花税'),
    minCommission = finite(options.minCommission ?? 5, '最低佣金'),
    slip = finite(options.slippage ?? 0.0005, '滑点'),
    limit = options.limitPct ?? 0.1;
  if (
    slip > 0.05 ||
    commission > 0.02 ||
    stamp > 0.02 ||
    minCommission > 1000 ||
    initial > 1e10 ||
    ![0.05, 0.1, 0.2, 0.3].includes(limit)
  )
    throw Error('费用、滑点、资金或涨跌停参数越界');
  if (bars.length < 4) throw Error('至少需要 4 根已收盘日 K');
  let cash = initial,
    qty = 0,
    entry = 0,
    pending = null,
    peak = initial,
    maxDrawdown = 0,
    totalFees = 0;
  const trades = [],
    curve = [],
    fills = [],
    skipped = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (pending) {
      const side = pending,
        onePrice = b.high_price === b.low_price,
        change = i ? b.open_price / bars[i - 1].close_price - 1 : 0;
      if (b.volume <= 0 || (onePrice && Math.abs(change) >= limit - 0.002))
        skipped.push({
          date: shDate(b.date_ms),
          side,
          reason: '停牌或一字涨跌停，不假定可成交',
        });
      else if (side === 'buy' && !qty) {
        const price = b.open_price * (1 + slip);
        let n = Math.max(
          0,
          Math.floor(
            Math.min(
              (cash - minCommission) / price,
              cash / (price * (1 + commission)),
            ) / 100,
          ) * 100,
        );
        if (
          n > 0 &&
          n * price +
            fees(n * price, side, { commission, stamp, minCommission }) >
            cash
        )
          n -= 100;
        if (n > 0) {
          const fee = fees(n * price, side, {
            commission,
            stamp,
            minCommission,
          });
          entry = n * price + fee;
          cash -= entry;
          qty = n;
          totalFees += fee;
          fills.push({ date: shDate(b.date_ms), side, qty: n, price, fee });
        }
      } else if (side === 'sell' && qty) {
        const price = b.open_price * (1 - slip),
          fee = fees(qty * price, side, { commission, stamp, minCommission }),
          proceeds = qty * price - fee;
        cash += proceeds;
        totalFees += fee;
        trades.push({
          date: shDate(b.date_ms),
          profit: proceeds - entry,
          returnPct: (proceeds / entry - 1) * 100,
        });
        fills.push({ date: shDate(b.date_ms), side, qty, price, fee });
        qty = 0;
        entry = 0;
      }
    }
    const equity = cash + qty * b.close_price;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, 1 - equity / peak);
    curve.push({ date: shDate(b.date_ms), equity });
    // Prefix-only rules: decision at close t, execution at open t+1. No executable user JS.
    const prefix = bars.slice(0, i + 1);
    pending = qty
      ? signal(prefix, s.sell)
        ? 'sell'
        : null
      : signal(prefix, s.buy)
        ? 'buy'
        : null;
  }
  const end = curve.at(-1).equity;
  return {
    initial,
    end,
    cash,
    quantity: qty,
    totalReturnPct: (end / initial - 1) * 100,
    maxDrawdownPct: maxDrawdown * 100,
    winRatePct: trades.length
      ? (trades.filter((t) => t.profit > 0).length / trades.length) * 100
      : null,
    closedTrades: trades.length,
    totalFees,
    curve,
    trades,
    fills,
    skipped,
    unexecutedSignal: pending,
    assumptions:
      '收盘信号→下一可见交易日开盘；100股整手；T+1；单标的、无杠杆；未平仓按末收盘市值，未扣未来卖出费用。不含分红、复权事件、盘口排队。未复权数据遇除权不可直接作收益结论。',
  };
}
function samplesToMinutes(samples) {
  const valid = samples
    .filter(
      (x) =>
        Number.isFinite(x.timestamp) &&
        x.last_price > 0 &&
        session(x.timestamp),
    )
    .sort((a, b) => a.timestamp - b.timestamp);
  const map = new Map();
  let prev = null;
  for (const x of valid) {
    const t = Math.floor(x.timestamp / 60000) * 60000,
      sameDay = prev && shDate(prev.timestamp) === shDate(x.timestamp),
      delta =
        sameDay && x.volume >= prev.volume ? x.volume - prev.volume : null;
    let b = map.get(t);
    if (!b) {
      b = {
        date_ms: t,
        open_price: x.last_price,
        high_price: x.last_price,
        low_price: x.last_price,
        close_price: x.last_price,
        previous_close: x.prev_price ?? null,
        volume: 0,
        volumeIncomplete: delta === null,
        count: 0,
        first: x.timestamp,
        last: x.timestamp,
        approximate: true,
      };
      map.set(t, b);
    }
    b.high_price = Math.max(b.high_price, x.last_price);
    b.low_price = Math.min(b.low_price, x.last_price);
    b.close_price = x.last_price;
    b.count++;
    b.last = x.timestamp;
    if (delta !== null) b.volume += delta;
    else b.volumeIncomplete = true;
    prev = x;
  }
  const bars = [...map.values()];
  const gaps = [];
  for (let i = 1; i < valid.length; i++) {
    const a = valid[i - 1].timestamp,
      b = valid[i].timestamp;
    if (shDate(a) !== shDate(b)) continue;
    let missing = 0;
    for (
      let t = Math.floor(a / 60000) * 60000 + 60000;
      t < Math.floor(b / 60000) * 60000;
      t += 60000
    )
      if (session(t)) missing++;
    if (missing) gaps.push({ from: a, to: b, missingMinutes: missing });
  }
  return {
    bars,
    gaps,
    description:
      '本机快照采样近似 OHLC；非逐笔/原生分钟K；分钟内高低价可能遗漏；累计成交量差跨间隔归属不精确，首样本量未知。未采到的交易时段不填补。',
  };
}
function executePaper(account, order, snapshot, timestamp, now = Date.now()) {
  code(order.thscode);
  if (!['buy', 'sell'].includes(order.side)) throw Error('方向错误');
  if (
    !Number.isInteger(order.quantity) ||
    order.quantity < 100 ||
    order.quantity % 100
  )
    throw Error('数量必须为100股整手');
  finite(snapshot.last_price, '报价', 0.00001);
  if (
    !Number.isFinite(timestamp) ||
    now - timestamp > 120000 ||
    timestamp > now + 5000 ||
    shDate(timestamp) !== shDate(now) ||
    !session(now) ||
    !session(timestamp)
  )
    throw Error('需要交易时段内120秒以内的真实快照');
  if (!(snapshot.volume > 0)) throw Error('无成交量，拒绝模拟成交');
  if (
    snapshot.high_price === snapshot.low_price &&
    snapshot.prev_price > 0 &&
    Math.abs(snapshot.last_price / snapshot.prev_price - 1) > 0.045
  )
    throw Error('一字板不假定可成交');
  const a = structuredClone(account),
    day = shDate(now),
    pos = a.positions[order.thscode] ?? { quantity: 0, lots: [], cost: 0 },
    price = snapshot.last_price * (order.side === 'buy' ? 1.0005 : 0.9995),
    amount = price * order.quantity,
    fee = fees(amount, order.side);
  if (order.side === 'buy') {
    if (a.cash < amount + fee) throw Error('模拟资金不足');
    a.cash -= amount + fee;
    pos.quantity += order.quantity;
    pos.cost += amount + fee;
    pos.lots.push({ day, quantity: order.quantity });
  } else {
    const available = pos.lots
      .filter((l) => l.day < day)
      .reduce((s, l) => s + l.quantity, 0);
    if (available < order.quantity) throw Error('可卖股数不足（A股T+1）');
    const unit = pos.cost / pos.quantity;
    let left = order.quantity;
    for (const l of pos.lots)
      if (l.day < day) {
        const n = Math.min(l.quantity, left);
        l.quantity -= n;
        left -= n;
      }
    a.cash += amount - fee;
    pos.cost -= unit * order.quantity;
    pos.quantity -= order.quantity;
    pos.lots = pos.lots.filter((l) => l.quantity);
  }
  a.positions[order.thscode] = pos;
  a.orders.unshift({
    ...order,
    price,
    fee,
    timestamp: now,
    id: require('node:crypto').randomUUID(),
  });
  return a;
}
module.exports = {
  shDate,
  session,
  code,
  fees,
  validateStrategy,
  validateBars,
  signal,
  backtest,
  samplesToMinutes,
  executePaper,
};
