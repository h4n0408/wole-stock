# Third-party and derivation notices

Required Notice: Copyright (c) 2026 jundizhou. Commercial use of easy-stock requires prior written permission from the copyright holder.

Original project: easy-stock, https://github.com/jundizhou/easy-stock

Upstream reference: easy-stock v1.7.4 (Git tag v1.7.4 / commit d75c12c). This derivative is for personal research and noncommercial simulation. Original LICENSE is reproduced in full in LICENSE and EASY-STOCK-LICENSE.txt in the Windows package.

Reused runtime files:
- src/components/KLineChart.tsx: derived from the local original; adapted to explicit Shanghai time, discontinuous sample paths and non-clipped volume scale.
- src/lib/kline.ts: original latest-trading-day selection and prior-close handling.
- src/lib/backend.ts: narrow local adapter for the original KLine type.
- The journal's premarket/intraday/postmarket emotion/index/sector field structure is adapted from the original MyReviewDiary.tsx. The original component (including local edits) is retained in upstream-reference/ for provenance; the new journal UI uses IPC and independent storage.

New code: independent Electron bootstrap/preload, Financial-API-only Node adapter, local store, DSL strategy engine, backtest, paper account, alerts and application layout. No upstream auto-updater, remote Git configuration, original user data, provider credentials or account services are included.

Other dependencies retain their own licenses. Electron includes Chromium, Node.js and associated third-party notices in LICENSE and LICENSES.chromium.html beside the executable. React/react-dom/scheduler licenses are in resources/app/node_modules. Development packages are declared and version-locked by package-lock.json; their notices remain with their installed packages. The easy-stock license does not relicense these dependencies or the Financial-API data.

Data protocol: https://fuyao.aicubes.cn/llms-full.txt (verified 2026-12-19). Access rights and data permissions remain those of the user's API account. No data service or AI purchase is included.
