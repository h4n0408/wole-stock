'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const DEFAULT_STRATEGY = {
  version: 1,
  name: '均线趋势示例',
  buy: [{ op: 'cross_up', period: 5 }],
  sell: [{ op: 'cross_down', period: 5 }],
};
function defaults() {
  return {
    version: 1,
    watchlist: [],
    quotes: {},
    samples: {},
    history: {},
    market: {},
    diary: {},
    alerts: [],
    events: [],
    strategy: DEFAULT_STRATEGY,
    backtest: null,
    ai: { url: '', model: '' },
    paper: { initial: 100000, cash: 100000, positions: {}, orders: [] },
    settings: { publicSupplement: true },
  };
}
class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'workspace.json');
    this.state = defaults();
    if (fs.existsSync(this.file)) {
      try {
        const loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (loaded.version !== 1) throw Error('version');
        this.state = { ...this.state, ...loaded };
      } catch {
        throw Error(
          '本地数据损坏或版本不兼容；已停止启动以保护原文件，请从 workspace.json.bak 恢复',
        );
      }
    }
  }
  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    if (fs.existsSync(this.file))
      fs.copyFileSync(this.file, this.file + '.bak');
    fs.renameSync(tmp, this.file);
  }
}
module.exports = { Store, defaults, DEFAULT_STRATEGY };
