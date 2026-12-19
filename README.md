<div align="center">

<img src="./docs/images/hero-banner.jpg" alt="Wole stock — A-Share Research, Review & Paper Trading Desktop Workbench" width="100%" />

<br />

# Wole stock

**面向个人研究与短线复盘的 Windows 本地 A 股桌面工作台**

[![Platform](https://img.shields.io/badge/Platform-Windows%20x64-1b2c42?style=flat-square&logo=windows)](https://github.com/h4n0408/wole-stock/releases)
[![Stack](https://img.shields.io/badge/Stack-Electron%20%7C%20React%2019%20%7C%20TypeScript-1f364d?style=flat-square)](#目录结构)
[![Data](https://img.shields.io/badge/Primary%20API-同花顺%20Financial--API-59472b?style=flat-square)](#数据源与隐私边界)
[![License](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-2d4a43?style=flat-square)](./LICENSE)

[核心特性](#-核心特性) · [界面预览](#-界面预览) · [数据源与隐私](#-数据源与隐私边界) · [快速开始](#-快速开始) · [本地打包](#-打包-windows-便携版) · [免责声明](#-免责声明与开源许可)

</div>

---

## ✨ 核心特性

- **行情工作台 & 全站 K 线缩放**
  - 自选股管理、名称/代码检索、同花顺热股榜与飙升榜（日榜 / 小时榜）、板块快速入口与键盘 `↑ / ↓` 切股。
  - 全站所有 **日 K / 周 K / 分时 / 分钟 K / 板块指数 K 线** 均支持**鼠标滚轮以光标为中心缩放**、缩放后**拖拽平移**、双击重置，以及图表**右下角缩放控件**。
- **完整分时回放与多周期分钟 K**
  - 针对同花顺 Financial-API 对外暂未开放 A 股分时/分钟 K 的限制，提供可选的**公开行情补充源**（零密钥按需请求）：打开「分时」即可查看**最近 5 个交易日完整 241 分钟分时价、均价线与成交量**；「分钟 K」支持 **1 / 5 / 15 / 30 / 60 分钟**切换。
  - 同时完整保留本机 30 秒快照采样与同花顺真实分时 CSV 导入回放，并与个股分时新闻双向联动定位。
- **板块排行多视图工作室**
  - 顶部一键切换 **矩形热图 / 涨跌榜单 / 量能榜单 / 资金曲线** 四种模式，支持概念与行业分类及 **今日 / 5日 / 20日 / 60日** 区间统计。
  - 采用 **Squarified Treemap** 算法与多级自适应字号排版，清晰呈现各板块名称、涨跌幅与成交额；点击任意板块即联动查看板块日 K / 周 K 与当前成分股。
- **独立复盘（情绪天梯 · 龙虎榜席位 · 异动偏离值 · 资讯时间线）**
  - **情绪与天梯**：涨停 / 跌停 / 炸板全分页股票池、封板率统计、连板梯队筛选与近 30 个交易日连板矩阵。
  - **龙虎榜与席位明细**：单日上榜清单与右侧**买方前 5 / 卖方前 5 席位详情**等高对齐展示（上榜理由、总买/净买/总卖比例条、逐席位买卖对比条、同花顺机构统计汇总与营业部历史战绩）；区间总流入板块对比支持**按名称或代码搜索板块**快捷加入。
  - **异动提醒与偏离值测算**：划分 **严重异动 / 热门股偏离值 / 重点监控 / 异动解读与快讯**，支持任意单股即时测算与热门股批量测算 **10日100% / 30日200% / 3日普通异动** 的当前最大偏离值、**当日触发异动空间与触发价**、**次日触发异动所需涨幅与触发价**，内置「次日指数假设涨跌幅」情景试算滑块。
- **策略实验室 · 模拟交易 · 交易日志 · 自定义 AI**
  - 无未来函数的前缀条件 DSL 历史回测（佣金/印花税/滑点/一字板过滤与逐日权益曲线）。
  - T+1 本地模拟账户、一次性价格阈值提醒、分日交易日志（盘前/盘中/盘后情绪/指数/板块/复盘总结），以及支持 OpenAI 兼容端点 `/models` 加载与主动上下文分析的自定义 AI 模块。

---

## 🖼 界面预览

> 说明：以下演示截图采集自离线演示数据环境，仅用于展示界面布局与交互功能，不包含真实账号凭据或实盘荐股含义。

### 1. 行情工作台 · 热门股（二六三）日 K 缩放与悬浮明细

左侧热门自选股池、中间以热门股「二六三（`002467.SZ`）」示范可滚轮缩放与拖拽平移的日 K 成交量图（右下角固定缩放控件，悬浮显示单日 OHLC 与涨跌幅）、右侧同花顺热榜与板块排行联动。

<img src="./docs/images/01-market-desk.png" alt="行情工作台与热门股二六三日K线缩放" width="100%" />

### 2. 个股分时走势 · 均价线与个股资讯联动

以「二六三（`002467.SZ`）」示范完整 241 分钟分时价、分时均价与成交量柱回放（支持最近 5 个交易日切换与午休自然断开），底部联动当日个股新闻时间线。

<img src="./docs/images/02-intraday-replay.png" alt="二六三个股分时走势与资讯联动" width="100%" />

### 3. 板块排行 · 矩形热图与多视图切换

顶部支持「矩形热图 / 涨跌榜单 / 量能榜单 / 资金曲线」一键切换，面积按成交额比例分配、红涨绿跌，板块名称自适应字号清晰呈现。

<img src="./docs/images/03-sector-treemap.png" alt="板块排行矩形热图" width="100%" />

### 4. 独立复盘 · 短线情绪、涨跌停连板梯队与原因热度

汇总所选交易日涨停 / 跌停 / 炸板 / 最高连板与封板率等情绪指标，联动展示涨停连板梯队股票池与右侧涨停原因热度排行。

<img src="./docs/images/04-review-emotion-ladder.png" alt="独立复盘情绪指标与涨跌停连板梯队" width="100%" />

### 5. 独立复盘 · 官方近 30 日连板梯队矩阵

按交易日倒序呈现二板至七板及以上连板晋级矩阵，直观追踪市场主线高度与接力断层，点击任意个股即可跳转查看 K 线与分时。

<img src="./docs/images/05-review-ladder-matrix.png" alt="独立复盘近30日连板梯队矩阵" width="100%" />

### 6. 独立复盘 · 龙虎榜与买五 / 卖五席位明细

单日龙虎榜股票列表与右侧席位详情等高对齐，直观呈现上榜理由、总买/净买/总卖比例条、机构汇总及买方/卖方前 5 席位买卖金额对比条。

<img src="./docs/images/06-dragon-seats.png" alt="龙虎榜与买五卖五席位明细" width="100%" />

### 7. 独立复盘 · 龙虎榜区间资金流入板块对比

基于公开龙虎榜 1 日榜实数与板块成分交集绘制多板块累计净买额走势曲线，支持按板块名称或代码快速搜索加入对比，右侧联动展示区间净额排名与板块内个股贡献。

<img src="./docs/images/07-dragon-sector-flow.png" alt="龙虎榜区间资金流入板块对比曲线" width="100%" />

### 8. 独立复盘 · 异动偏离值与当日 / 次日触发涨幅测算

对照交易所基准指数（上证A指 / 深证A指 / 创业板综指 / 科创50 / 北证50）实时测算 10日100% / 30日200% / 3日异动偏离值、当日触发空间与次日触发所需涨幅，支持次日指数涨跌幅情景试算。

<img src="./docs/images/08-anomaly-deviation.png" alt="异动提醒与偏离值触发测算" width="100%" />

---

## 🔐 数据源与隐私边界

| 数据能力 | 来源说明 | 凭据与开关控制 |
|---|---|---|
| 日 K、行情快照、热榜、板块目录与成分、涨跌停/连板矩阵、龙虎榜日榜/机构/营业部、异动监控与快讯 | [同花顺 Financial-API](https://fuyao.aicubes.cn) 公开 REST 接口 | 仅在应用「连接设置」本地输入个人 Key，经 Windows DPAPI 加密存至本地 `data/secrets.bin` |
| 个股近 5 日分时、5/15/30/60 分钟 K、龙虎榜逐席位买卖明细、交易所 A 股基准指数补充 | 东方财富 / 腾讯公开行情补充源（按需触发） | **绝不发送任何 API Key 或个人凭据**；可在「连接设置」一键关闭 |
| 自定义 AI 分析 | 用户自行配置的 OpenAI 兼容 HTTPS 端点 | 独立加密存储，强制服务地址绑定确认，默认不发送本地行情上下文 |

**本地安全设计**：
- 首次启动零自动联网、零内置演示密钥、零遥测与上游自动更新器。
- 渲染进程启用 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false` 与严格 CSP（`connect-src 'none'`），全部网络请求经主进程白名单 IPC 代理。
- 业务数据以原子写入保存于 `data/workspace.json`（保留 `.bak` 备份），密钥加密保存于 `data/secrets.bin`；`.gitignore` 已默认屏蔽所有本地数据与密钥文件。

---

## 🚀 快速开始

### 方式一：直接下载 Windows 免安装便携版

前往本仓库的 [Releases](https://github.com/h4n0408/wole-stock/releases) 页面下载 `WoleStock-Windows-x64.zip`，解压至任意可写目录后双击 `WoleStock.exe` 运行（请保留压缩包内全部同级文件，勿单独移动 EXE）。

### 方式二：从源码运行（Node.js 20+）

```bash
git clone https://github.com/h4n0408/wole-stock.git
cd wole-stock
npm install
npm run build
npm start
```

### 运行类型检查与单元测试

```bash
npm run typecheck
npm test
npm run verify
```

### 打包 Windows 便携版

```bash
npm run package:win
```

构建产物将生成在 `release/WoleStock-win32-x64/`（请勿将运行后生成的 `data/` 目录提交到公共仓库）。

---

## 📁 目录结构

```text
wole-stock/
├── desktop/             # Electron 主进程、preload 桥接、本地存储、旧版迁移与 IPC 处理器
├── lib/                 # 同花顺接口适配器、异动偏离值引擎、回测/模拟撮合引擎与公开补充源
├── src/                 # React 19 + TypeScript 界面、KLineChart 缩放图表与样式
├── tests/               # Node 内置测试套件（44 项纯本地离线单测）
├── scripts/             # 类型检查/单测/构建脚本与 Windows 便携版打包脚本
├── docs/images/         # README 封面图与功能展示截图
├── upstream-reference/  # 衍生组件上游参考对照
├── LICENSE              # PolyForm Noncommercial License 1.0.0
└── THIRD-PARTY-NOTICES.md
```

---

## ⚖️ 免责声明与开源许可

- **免责声明**：本软件仅用于个人证券行情研究、短线复盘与本地模拟交易，不构成任何投资建议，亦不提供任何实盘交易下单通道。市场有风险，投资需谨慎。
- **开源许可**：本项目包含衍生自 [easy-stock](https://github.com/jundizhou/easy-stock) v1.7.4 的图表与交易日志结构组件，整体遵循 **PolyForm Noncommercial License 1.0.0**（非商业使用许可）。使用或二次分发请保留 [LICENSE](./LICENSE) 与 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
