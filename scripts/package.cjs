'use strict';
const packager = require('@electron/packager');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const source = path.resolve(__dirname, '..');
const out = path.join(source, 'release');
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'wole-stock-stage-'));
const target = path.join(out, 'WoleStock-win32-x64');

async function main() {
  if (!fs.existsSync(path.join(source, 'dist/index.html'))) {
    throw Error('请先运行 npm run build 生成前端构建产物 dist/');
  }
  fs.mkdirSync(out, { recursive: true });
  try {
    // Explicit production allowlist: never bundle local data, secrets, tests, or caches.
    for (const name of ['desktop', 'lib', 'dist', 'LICENSE', 'THIRD-PARTY-NOTICES.md']) {
      fs.cpSync(path.join(source, name), path.join(stage, name), { recursive: true });
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
    fs.writeFileSync(
      path.join(stage, 'package.json'),
      JSON.stringify({ ...pkg, scripts: {}, dependencies: {}, devDependencies: {} }, null, 2),
    );
    const results = await packager({
      dir: stage,
      name: 'WoleStock',
      executableName: 'WoleStock',
      platform: 'win32',
      arch: 'x64',
      electronVersion: '38.8.6',
      appVersion: pkg.version || '1.0.0',
      out,
      overwrite: true,
      prune: false,
      asar: true,
      appCopyright: 'Derived components Copyright (c) 2026 jundizhou. PolyForm Noncommercial 1.0.0.',
      win32metadata: {
        CompanyName: 'Wole stock',
        FileDescription: 'Wole stock',
        ProductName: 'Wole stock',
        InternalName: 'WoleStock',
      },
    });
    for (const dir of results) {
      fs.copyFileSync(path.join(source, 'LICENSE'), path.join(dir, 'EASY-STOCK-LICENSE.txt'));
      fs.copyFileSync(path.join(source, 'README.md'), path.join(dir, 'README.md'));
      fs.copyFileSync(
        path.join(source, 'THIRD-PARTY-NOTICES.md'),
        path.join(dir, 'THIRD-PARTY-NOTICES.md'),
      );
      console.log('Windows x64 portable built at:', dir);
    }
    if (fs.existsSync(path.join(target, 'data'))) {
      console.warn('Warning: target contains data/ directory; exclude data/ before distributing.');
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
