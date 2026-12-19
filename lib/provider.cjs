'use strict';
const BASE = 'https://fuyao.aicubes.cn';
const routes = {
  search: '/api/meta/tickers/search',
  snapshot: '/api/a-share/prices/snapshot',
  historical: '/api/a-share/prices/historical',
  historicalBatch: '/api/a-share/prices/historical-batch',
  pool: '/api/a-share/special-data/limit-up-pool',
  down: '/api/a-share/special-data/limit-down-pool',
  broken: '/api/a-share/special-data/limit-break-pool',
  ladder: '/api/a-share/special-data/limit-up-ladder',
  catalog: '/api/a-share-index/catalog/ths-index-list',
  hot: '/api/a-share/special-data/hot-stock-list',
  skyrocket: '/api/a-share/special-data/skyrocket-list',
  indexSnapshot: '/api/a-share-index/prices/snapshot',
  members: '/api/a-share-index/constituents/ths-stock-list',
  indexHistory: '/api/a-share-index/prices/historical',
  indexHistoryBatch: '/api/a-share-index/prices/historical-batch',
  calendar: '/api/a-share/calendar/trading-days',
  dragon: '/api/a-share/special-data/dragon-tiger-list',
  dragonInstitution: '/api/a-share/special-data/dragon-tiger-stock-institution',
  dragonDeptClassic: '/api/a-share/special-data/dragon-tiger-department-classic-record',
  dragonDeptHistory: '/api/a-share/special-data/dragon-tiger-department-history',
  monitor: '/api/a-share/special-data/abnormal-monitor-list',
  anomalyList: '/api/a-share/special-data/anomaly-analysis-list',
  analysis: '/api/news/anomaly/analysis',
  stockNews: '/api/news/stock/timeline-list',
  flash: '/api/news/flash/list',
};
class Provider {
  constructor(getKey, transport = fetch) {
    this.getKey = getKey;
    this.transport = transport;
    this.blockUntil = 0;
    this.tail = Promise.resolve();
    this.last = 0;
    this.cache = new Map();
    this.pending = new Map();
    this.usage = { day: require('./engine.cjs').shDate(Date.now()), requests: 0, hits: 0, budget: 500 };
  }
  async request(kind, params = {}) {
    if (!routes[kind]) throw Error('未开放该行情接口');
    if (kind === 'indexSnapshot' && !params.thscodes) throw Error('指数快照必须传 thscodes');
    const day = require('./engine.cjs').shDate(Date.now());
    if (day !== this.usage.day) this.usage = { ...this.usage, day, requests: 0, hits: 0 };
    const cacheKey = kind + JSON.stringify(params);
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() < cached.until) { this.usage.hits++; return { ...cached.data, cached: true }; }
    if (this.pending.has(cacheKey)) return this.pending.get(cacheKey);
    const task = async () => {
      const key = this.getKey();
      if (!key) throw Error('请先在连接设置中本地输入 Financial-API 密钥');
      if (Date.now() < this.blockUntil)
        throw Error('已限流，等待冷却或次日再试');
      if (this.usage.requests >= this.usage.budget) throw Error('本地每日请求预算已达上限，请在设置调整或次日再试');
      const wait = Math.max(0, 1100 - (Date.now() - this.last));
      if (wait) await new Promise((r) => setTimeout(r, wait));
      this.last = Date.now();
      const url = new URL(routes[kind], BASE);
      for (const [k, v] of Object.entries(params))
        if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
      this.usage.requests++;
      this.onUsage?.();
      let response;
      try {
        response = await this.transport(url, {
          headers: { 'X-api-key': key, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        throw Error('Financial-API 网络连接失败或超时');
      }
      let body;
      try {
        body = await response.json();
      } catch {
        if (response.status === 429) {
          this.blockUntil = Date.now() + 60000;
          this.usage.blockUntil = this.blockUntil; this.onUsage?.();
          throw Error('Financial-API HTTP 429，暂停60秒');
        }
        throw Error('Financial-API 返回了非JSON响应');
      }
      if (response.status === 429 || body.code === 4001) {
        const daily = String(body.message).includes('daily_limited');
        this.blockUntil = daily
          ? Date.parse(
              require('./engine.cjs').shDate(Date.now() + 86400000) +
                'T00:00:00+08:00',
            )
          : Date.now() + 60000;
        this.usage.blockUntil = this.blockUntil; this.onUsage?.();
        throw Error(
          daily
            ? '今日额度已用完，停止自动调用至上海时区次日'
            : '请求过快，暂停60秒后手动重试',
        );
      }
      const messages = {
        2001: '密钥无效或未认证',
        2003: '该密钥无此接口权限',
        3001: '标的不存在',
        3002: '数据未就绪',
        3004: '标的类型不支持',
        5001: '服务内部错误',
        5002: '上游服务超时',
        5003: '数据源不可用',
        1001: '缺少必填参数',
        1002: '参数格式错误',
        1003: '参数超出范围',
        1004: '参数冲突',
      };
      if (!response.ok || body.code !== 0)
        throw Error(
          `Financial-API ${Number(body.code) || response.status}：${messages[body.code] ?? '请求失败'}`,
        );
      const isSingleObj = kind === 'dragonDeptClassic';
      const records = isSingleObj
        ? [body.data]
        : kind === 'dragon'
          ? (params.board_type === 'hot_money' ? body.data?.hot_money_items : body.data?.stock_items)
          : ['stockNews', 'flash', 'analysis'].includes(kind)
            ? body.data?.items
            : body.data?.item;
      if (!body.data || (!isSingleObj && !Array.isArray(records)))
        throw Error('Financial-API 响应不符合该接口列表契约');
      const result = {
        ...body.data,
        timestamp: body.data.timestamp ?? null,
        item: records,
        pagination: body.data.pagination ?? null,
        total: body.data.total ?? null,
        window: body.data.window ?? null,
        receivedAt: Date.now(),
        source: '同花顺 Financial-API',
      };
      const ttl = ({ catalog: 86400000, members: 3600000, historical: 300000, historicalBatch: 300000, indexHistory: 300000, indexHistoryBatch: 300000, calendar: 86400000, dragon: 3600000, dragonInstitution: 3600000, dragonDeptClassic: 3600000, dragonDeptHistory: 3600000, monitor: 60000, anomalyList: 60000, analysis: 60000, stockNews: 60000, flash: 60000, hot: 60000, skyrocket: 60000, indexSnapshot: 60000 })[kind] ?? 10000;
      this.cache.set(cacheKey, { data: result, until: Date.now() + ttl });
      if (this.cache.size > 1000) this.cache.delete(this.cache.keys().next().value);
      return result;
    };
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => {});
    this.pending.set(cacheKey, result);
    try { return await result; } finally { this.pending.delete(cacheKey); }
  }
}
module.exports = { Provider, BASE, routes };
