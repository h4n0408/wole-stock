'use strict';
const {
  app,
  BrowserWindow,
  ipcMain,
  safeStorage,
  Notification,
  dialog,
  shell,
  session: electronSession,
} = require('electron');
const path = require('node:path'),
  fs = require('node:fs');
const { Store } = require('./store.cjs');
const E = require('../lib/engine.cjs');
const { Provider } = require('../lib/provider.cjs');
const AI = require('../lib/ai.cjs');
const Migration = require('./migrate.cjs');
const { rankSectors } = require('../lib/sectors.cjs');
const createReviewActions = require('./review-actions.cjs');
let reviewActions;
const testArg = process.argv.find((x) => x.startsWith('--verify-data='));
// Unique application identity. Never touch easy-stock's directory, registry, or updater.
app.setName('WoleStock');
app.setAppUserModelId('local.wole.stock');
const dataRoot = testArg ? path.resolve(testArg.slice(14)) : path.join(app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath(), 'data');
const importedProfile = fs.existsSync(path.join(dataRoot,'encryption-profile.json'));
// Chromium's OS-wrapped encryption key must travel with secrets.bin. Keep it separate from business data.
app.setPath('userData', path.join(dataRoot, importedProfile ? 'runtime-import' : 'runtime-default'));
if (!app.requestSingleInstanceLock()) app.quit();
let store,
  win,
  secret = {},
  timer = null,
  sampling = false,
  activeSymbol = null,
  importing = false,
  pendingRestart = false,
  credentialError = '';
const secretsFile = () => path.join(dataRoot, 'secrets.bin');
function secretLoad() {
  if (fs.existsSync(secretsFile())) {
    if (!safeStorage.isEncryptionAvailable())
      throw Error('Windows安全存储不可用');
    try {
      secret = JSON.parse(
        safeStorage.decryptString(fs.readFileSync(secretsFile())),
      );
    } catch {
      credentialError = '本机密钥无法解密。已保留原加密文件；请备份并移出 secrets.bin 后重新输入密钥。';
      secret = {};
    }
  }
}
function secretSave() {
  if (credentialError && fs.existsSync(secretsFile())) throw Error(credentialError);
  credentialError = '';
  if (!safeStorage.isEncryptionAvailable())
    throw Error('Windows安全存储不可用，拒绝明文保存');
  const tmp = secretsFile() + '.tmp';
  fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(secret)));
  fs.renameSync(tmp, secretsFile());
}
const provider = new Provider(() => secret.financial);
function view() {
  return {
    ...store.state,
    connection: {
      hasKey: !!secret.financial,
      hasAIKey: !!secret.ai,
      encrypted: safeStorage.isEncryptionAvailable(),
      sampling,
      blockedUntil: provider.blockUntil,
      usage: { ...provider.usage },
      aiBoundBase: secret.aiBase || null,
      activeSymbol,
      pendingRestart,
      credentialError,
      publicSupplement: store.state.settings?.publicSupplement !== false,
      canImport: Migration.isEmpty(store.state) && !fs.existsSync(secretsFile()),
    },
    dataPath: dataRoot,
  };
}
function save() {
  store.save();
  win?.webContents.send('state', view());
}
function str(s, max = 10000) {
  if (typeof s !== 'string' || s.length > max) throw Error('文本为空或过长');
  return s;
}
function date(v) {
  str(v, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v + 'T00:00:00+08:00'))
  )
    throw Error('日期格式错误');
  return v;
}
function notify(title, body) {
  store.state.events.unshift({
    id: require('node:crypto').randomUUID(),
    timestamp: Date.now(),
    title,
    body,
  });
  store.state.events = store.state.events.slice(0, 500);
  if (Notification.isSupported()) new Notification({ title, body }).show();
}
async function refresh(codes) {
  if (!codes.length) throw Error('请先添加自选');
  codes.forEach(E.code);
  const data = await provider.request('snapshot', {
    thscodes: codes.join(','),
  });
  for (const q of data.item) {
    if (
      !codes.includes(q.thscode) ||
      !Number.isFinite(q.last_price) ||
      q.last_price <= 0
    )
      continue;
    store.state.quotes[q.thscode] = {
      ...q,
      timestamp: data.timestamp,
      receivedAt: data.receivedAt,
    };
    if (Number.isFinite(data.timestamp) && E.session(data.timestamp)) {
      const list = store.state.samples[q.thscode] ?? [];
      if (!list.some((s) => s.timestamp === data.timestamp)) {
        list.push({
          ...q,
          timestamp: data.timestamp,
          receivedAt: data.receivedAt,
        });
        store.state.samples[q.thscode] = list.slice(-20000);
      }
    }
    for (const a of store.state.alerts) {
      if (!a.enabled || a.thscode !== q.thscode) continue;
      const fresh =
        Number.isFinite(data.timestamp) &&
        Date.now() - data.timestamp < 120000 &&
        E.shDate(data.timestamp) === E.shDate(Date.now()) &&
        E.session(data.timestamp);
      if (
        fresh &&
        ((a.direction === 'above' && q.last_price >= a.price) ||
          (a.direction === 'below' && q.last_price <= a.price))
      ) {
        a.enabled = false;
        a.triggeredAt = data.timestamp;
        notify(
          '价格信号 · ' + q.thscode,
          `${a.direction === 'above' ? '达到上方' : '达到下方'}阈值 ${a.price}，行情时间 ${new Date(data.timestamp).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
        );
      }
    }
  }
  save();
  return data;
}
function startSampling() {
  if (timer) clearInterval(timer);
  sampling = true;
  timer = setInterval(async () => {
    if (!E.session(Date.now())) return;
    const codes = [...new Set([...store.state.watchlist.map(s => s.thscode), ...(activeSymbol ? [activeSymbol] : [])])];
    if (!codes.length) return;
    try {
      await refresh(codes);
    } catch (e) {
      stopSampling();
      notify('采样已停止', e.message);
      save();
    }
  }, 30000);
}
function stopSampling() {
  sampling = false;
  if (timer) clearInterval(timer);
  timer = null;
}
async function action(name, p = {}) {
  if (pendingRestart && !['state','minutes','focus','dataFolder','restartImported'].includes(name)) throw Error('导入完成，请先重启以启用旧版加密配置');
  if (importing && name !== 'state') throw Error('正在导入，请稍后再操作');
  if (Object.hasOwn(reviewActions, name)) return reviewActions[name](p);
  switch (name) {
    case 'restartImported':
      if (!pendingRestart) throw Error('当前无需重启导入');
      app.relaunch(); app.quit(); return { message: '正在重启' };
    case 'focus':
      activeSymbol = p.thscode ? E.code(p.thscode) : null;
      return { activeSymbol };
    case 'detail': {
      const c = E.code(p.thscode);
      activeSymbol = c;
      const errors = [];
      try { await refresh([c]); if (E.session(Date.now()) && secret.financial && !sampling) startSampling(); } catch(e) { errors.push(e.message); }
      const h = store.state.history[c];
      const now = E.shDate(Date.now());
      if (!h || (h.rangeMode !== 'manual' && (h.end < now || Date.now() - h.receivedAt > 300000))) {
        try { await action('history', { thscode: c, start: E.shDate(Date.now() - 366 * 86400000), end: now }); } catch(e) { errors.push(e.message); }
      }
      return { thscode: c, errors };
    }
    case 'hot': {
      const kind = p.kind === 'skyrocket' ? 'skyrocket' : 'hot';
      const period = p.period === 'hour' ? 'hour' : 'day';
      const data = await provider.request(kind, { period, limit: 100 });
      store.state.boards ??= {};
      store.state.boards[kind + ':' + period] = { ...data, period };
      save(); return view();
    }
    case 'sectors': {
      const data = await rankSectors(provider, p.tag);
      store.state.sectors ??= {};
      store.state.sectors[p.tag] = data;
      save(); return view();
    }
    case 'budget': {
      const budget = Number(p.budget);
      if (!Number.isInteger(budget) || budget < 1 || budget > 100000) throw Error('预算须为1–100000整数');
      provider.usage.budget = budget; provider.onUsage?.(); save(); return view();
    }
    case 'publicSupplement': {
      store.state.settings ??= {};
      store.state.settings.publicSupplement = p.enabled !== false;
      save();
      return view();
    }
    case 'importLegacy': {
      if (importing) throw Error('导入正在进行');
      importing = true;
      try {
        if (!Migration.isEmpty(store.state) || fs.existsSync(secretsFile())) throw Error('新版已有数据或密钥，拒绝覆盖；请使用全新便携副本导入');
        const selected = await dialog.showOpenDialog(win, { title: '请先关闭旧版，再选择旧版 data 文件夹（仅本地复制）', properties: ['openDirectory'] });
        if (selected.canceled) return { canceled: true };
        const confirm = await dialog.showMessageBox(win, { type: 'question', title: '本地导入旧版', message: '将复制所选目录中的工作台数据和 Windows 加密密钥；旧版不修改，新版停止采样。AI 密钥必须另行确认服务地址绑定。只在同一 Windows 用户下兼容。', detail: selected.filePaths[0], buttons: ['取消', '导入数据和密钥（重启后启用）', '仅导入数据（重新填密钥）'], defaultId: 0, cancelId: 0 });
        if (![1,2].includes(confirm.response)) return { canceled: true };
        stopSampling();
        store.state = Migration.importLocal(selected.filePaths[0], dataRoot, store.state, (_encrypted, oldRoot) => Migration.encryptionProfile(oldRoot), confirm.response === 1);
        pendingRestart = !!store.state.migration.pendingRestart;
        provider.cache.clear(); save(); return view();
      } finally { importing = false; }
    }
    case 'state':
      return view();
    case 'credentials': {
      if (p.financial !== undefined) {
        secret.financial = str(p.financial, 1000).trim();
        provider.cache.clear();
        if (!secret.financial) stopSampling();
      }
      if (p.ai !== undefined) {
        secret.ai = str(p.ai, 1000).trim();
        delete secret.aiBase;
      }
      secretSave();
      save();
      return view();
    }
    case 'testConnection': {
      const d = await provider.request('snapshot', { thscodes: '600519.SH' });
      return {
        message: `连接成功 · ${d.item.length} 条记录`,
        timestamp: d.timestamp,
      };
    }
    case 'search':
      return provider.request('search', {
        q: str(p.q, 80),
        asset_type: 'a-share',
        limit: 20,
      });
    case 'watchAdd': {
      const c = E.code(p.thscode);
      if (store.state.watchlist.length >= 100) throw Error('自选上限100');
      if (!store.state.watchlist.some((s) => s.thscode === c)) {
        store.state.watchlist.push({ thscode: c, name: str(p.name || c, 100) });
        save();
      }
      return view();
    }
    case 'watchRemove': {
      const c = E.code(p.thscode);
      store.state.watchlist = store.state.watchlist.filter(
        (x) => x.thscode !== c,
      );
      save();
      return view();
    }
    case 'snapshot':
      await refresh(
        p.thscode
          ? [E.code(p.thscode)]
          : store.state.watchlist.map((s) => s.thscode),
      );
      return view();
    case 'sampling': {
      if (p.enabled) {
        if (!secret.financial) throw Error('请先配置密钥');
        if (!store.state.watchlist.length && !activeSymbol) throw Error('请先选择个股或添加自选');
        startSampling();
        try {
          await refresh([...new Set([...store.state.watchlist.map(s => s.thscode), ...(activeSymbol ? [activeSymbol] : [])])]);
        } catch (e) {
          stopSampling();
          throw e;
        }
      } else stopSampling();
      save();
      return view();
    }
    case 'minutes':
      return E.samplesToMinutes(store.state.samples[E.code(p.thscode)] ?? []);
    case 'history': {
      const c = E.code(p.thscode),
        start = Date.parse(date(p.start) + 'T00:00:00+08:00'),
        end = Date.parse(date(p.end) + 'T23:59:59+08:00');
      if (end < start || end - start > 10 * 366 * 86400000)
        throw Error('日期区间须在10年以内');
      const data = await provider.request('historical', {
        thscode: c,
        start,
        end,
        interval: '1d',
        adjust: 'none',
      });
      const bars = E.validateBars(data.item.filter(b => b.date_ms >= start && b.date_ms <= end));
      if (!p.manual && store.state.history[c]?.rangeMode === 'manual') return view();
      store.state.history[c] = {
        ...data,
        item: bars,
        adjust: 'none',
        rangeMode: p.manual ? 'manual' : 'auto',
        start: p.start,
        end: p.end,
      };
      save();
      return view();
    }
    case 'market': {
      const d = Date.parse(date(p.date) + 'T00:00:00+08:00');
      let results = { date: p.date, receivedAt: Date.now(), errors: {} };
      for (const kind of ['pool', 'down', 'broken']) {
        try {
          let item = [],
            first = await provider.request(kind, {
              date_ms: d,
              page: 1,
              size: 200,
              ...(kind === 'pool'
                ? { sort_field: 'continue_day_cnt', sort_dir: 'desc' }
                : {}),
            });
          item.push(...first.item);
          const pages = first.pagination?.pages ?? 1;
          for (let page = 2; page <= Math.min(pages, 30); page++) {
            const more = await provider.request(kind, {
              date_ms: d,
              page,
              size: 200,
              ...(kind === 'pool'
                ? { sort_field: 'continue_day_cnt', sort_dir: 'desc' }
                : {}),
            });
            item.push(...more.item);
          }
          results[kind] = { ...first, item, complete: pages <= 30 };
        } catch (e) {
          results.errors[kind] = e.message;
          if (Date.now() < provider.blockUntil) break;
        }
      }
      store.state.market = { ...results, ladder: store.state.market.ladder };
      save();
      return view();
    }
    case 'ladder': {
      const data = await provider.request('ladder', {});
      store.state.market.ladder = data;
      save();
      return view();
    }
    case 'catalog': {
      if (!['cn_concept', 'industry', 'region', 'tszs'].includes(p.tag))
        throw Error('板块类型错误');
      return provider.request('catalog', { tag: p.tag });
    }
    case 'members': {
      const c = str(p.thscode, 20);
      if (!/^\d{6}\.(TI|SH|SZ)$/.test(c)) throw Error('板块代码错误');
      const data = await provider.request('members', { thscode: c });
      store.state.market.members = { ...data, thscode: c };
      save();
      return data;
    }
    case 'memberQuotes': {
      if (!Array.isArray(p.codes) || !p.codes.length || p.codes.length > 6000) throw Error('成分行情代码须为1–6000只');
      const codes = [...new Set(p.codes.map(E.code))];
      const errors = []; const item = [];
      for (let i = 0; i < codes.length; i += 80) {
        try { const data = await refresh(codes.slice(i,i + 80)); item.push(...data.item); }
        catch(e) { errors.push(e.message); if (provider.blockUntil > Date.now() || provider.usage.requests >= provider.usage.budget) break; }
      }
      return { covered: new Set(item.map(x => x.thscode)).size, total: codes.length, errors, timestamp: Date.now() };
    }
    case 'strategy': {
      E.validateStrategy(p.strategy);
      store.state.strategy = p.strategy;
      save();
      return view();
    }
    case 'backtest': {
      const c = E.code(p.thscode),
        h = store.state.history[c];
      if (!h) throw Error('请先获取该股日K');
      const today = E.shDate(Date.now());
      const bars = h.item.filter((b) => E.shDate(b.date_ms) < today);
      const result = E.backtest(bars, store.state.strategy, p.options);
      store.state.backtest = {
        ...result,
        thscode: c,
        runAt: Date.now(),
        strategy: store.state.strategy,
        options: p.options,
        source: 'Financial-API 未复权已收盘日K',
        excludedToday: true,
      };
      save();
      return view();
    }
    case 'paperOrder': {
      const c = E.code(p.thscode);
      const fresh = await refresh([c]);
      const q = fresh.item.find((x) => x.thscode === c);
      if (!q) throw Error('本次请求没有返回该股真实报价');
      store.state.paper = E.executePaper(
        store.state.paper,
        { thscode: c, side: p.side, quantity: Number(p.quantity) },
        q,
        fresh.timestamp,
      );
      save();
      return view();
    }
    case 'alertAdd': {
      const c = E.code(p.thscode);
      if (
        !['above', 'below'].includes(p.direction) ||
        !Number.isFinite(p.price) ||
        p.price <= 0
      )
        throw Error('提醒参数错误');
      if (store.state.alerts.length >= 200) throw Error('提醒上限200');
      store.state.alerts.push({
        id: require('node:crypto').randomUUID(),
        thscode: c,
        direction: p.direction,
        price: p.price,
        enabled: true,
      });
      save();
      return view();
    }
    case 'alertRemove':
      store.state.alerts = store.state.alerts.filter((x) => x.id !== p.id);
      save();
      return view();
    case 'diary': {
      const d = date(p.date),
        fields = [
          'premarket',
          'intraday',
          'postmarket_emotion',
          'postmarket_index',
          'postmarket_sectors',
          'trades',
          'lessons',
        ];
      const doc = { updatedAt: Date.now() };
      for (const f of fields) doc[f] = str(p.content[f] ?? '', 50000);
      store.state.diary[d] = doc;
      save();
      return view();
    }
    case 'aiModels': {
      const config = AI.boundKey({ input: str(p.url, 2048), key: p.key, savedKey: secret.ai, savedBase: secret.aiBase, confirmBinding: p.confirmBinding });
      return AI.loadModels(config);
    }
    case 'aiSettings': {
      const config = AI.boundKey({ input: str(p.url, 2048), key: p.key, savedKey: secret.ai, savedBase: secret.aiBase, confirmBinding: p.confirmBinding });
      const model = str(p.model || '', 200).trim();
      secret.ai = config.key;
      secret.aiBase = config.base;
      secretSave();
      store.state.ai = { url: config.chat, model };
      save(); return view();
    }
    case 'ai': {
      const { url, model } = store.state.ai;
      if (!url || !model || !secret.ai)
        throw Error('请先配置自定义AI地址、模型与独立AI密钥');
      const config = AI.boundKey({ input: url, savedKey: secret.ai, savedBase: secret.aiBase });
      const prompt = str(p.prompt, 12000);
      const context = p.context
        ? {
            watchlist: store.state.watchlist,
            quotes: store.state.quotes,
            market: store.state.market,
            paper: store.state.paper,
          }
        : {};
      let r;
      try {
        r = await fetch(config.chat, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(60000),
          headers: {
            Authorization: `Bearer ${secret.ai}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            messages: [
              {
                role: 'system',
                content:
                  '你是中文A股研究助手。仅依据提供的真实数据，明确时效、缺失和不确定性。禁止声称已下实盘订单。',
              },
              {
                role: 'user',
                content:
                  prompt +
                  '\n用户授权发送的本地上下文：' +
                  JSON.stringify(context),
              },
            ],
            stream: false,
          }),
        });
      } catch {
        throw Error('AI网络连接失败或超时');
      }
      if (!r.ok) throw Error(`AI服务HTTP ${r.status}`);
      const data = await r.json();
      const text = data.choices?.[0]?.message?.content;
      if (typeof text !== 'string')
        throw Error('AI返回非标准chat/completions结构');
      return { text, model, timestamp: Date.now() };
    }
    case 'export': {
      const result = await dialog.showSaveDialog(win, {
        title: '导出本地工作台数据（不含密钥）',
        defaultPath: 'wole-stock-backup.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (result.canceled) return { canceled: true };
      fs.writeFileSync(result.filePath, JSON.stringify(store.state, null, 2));
      return { message: '已导出（不含密钥）' };
    }
    case 'dataFolder':
      await shell.openPath(dataRoot);
      return { message: '已打开独立数据目录' };
    default:
      throw Error('未知操作');
  }
}
app.whenReady().then(() => {
  try {
    store = new Store(dataRoot);
    reviewActions = createReviewActions({store,provider,save,notify,dialog,win:()=>win});
    secretLoad();
    if (store.state.migration?.pendingRestart) {
      store.state.migration.pendingRestart = false;
      store.state.migration.message = credentialError ? '旧版数据已导入；密钥无法解密，需重新输入' : '旧版本地导入完成，采样保持关闭；AI 密钥需确认服务地址';
      delete secret.aiBase;
      if (fs.existsSync(secretsFile()) && !credentialError) secretSave();
      store.save();
    }
    if (store.state.requestUsage?.day === E.shDate(Date.now())) { provider.usage = store.state.requestUsage; provider.blockUntil = provider.usage.blockUntil || 0; }
    provider.onUsage = () => { store.state.requestUsage = { ...provider.usage }; store.save(); };
  } catch (e) {
    dialog.showErrorBox('数据保护', e.message);
    app.quit();
    return;
  }
  const ses = electronSession.defaultSession;
  ses.setPermissionRequestHandler((_w, _p, callback) => callback(false));
  ses.webRequest.onBeforeRequest((details, cb) =>
    cb({
      cancel:
        !details.url.startsWith('file://') &&
        !details.url.startsWith('devtools://'),
    }),
  );
  win = new BrowserWindow({
    width: 1500,
    height: 900,
    minWidth: 1000,
    minHeight: 720,
    backgroundColor: '#0b1019',
    title: 'Wole stock',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['返回保存日志', '放弃本次未保存编辑并关闭'],
      defaultId: 0,
      cancelId: 0,
      title: '日志尚未保存',
      message: '当前日志有未保存编辑，请返回日志页面保存。',
    });
    if (choice === 1) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  ipcMain.handle('action', async (event, name, p) => {
    if (
      event.sender !== win.webContents ||
      !event.senderFrame.url.startsWith('file://')
    )
      return { ok: false, error: '拒绝来源' };
    try {
      return { ok: true, data: await action(name, p) };
    } catch (e) {
      let message = String(e.message);
      for (const value of Object.values(secret))
        if (value) message = message.split(value).join('[已隐藏]');
      return { ok: false, error: message.slice(0, 500) };
    }
  });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
});
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => {
  stopSampling();
  app.quit();
});
