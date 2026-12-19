'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const tests = fs
  .readdirSync(path.join(root, 'tests'))
  .filter((n) => n.endsWith('.test.cjs'))
  .sort()
  .map((n) => path.join(root, 'tests', n));

const steps = [
  ['typecheck', [path.join(root, 'node_modules/typescript/bin/tsc'), '--noEmit']],
  ['unit', ['--test', ...tests]],
  ['build', [path.join(root, 'node_modules/vite/bin/vite.js'), 'build']],
];

for (const [name, args] of steps) {
  const r = spawnSync(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    timeout: 60000,
  });
  if (r.status !== 0) {
    console.error(`[FAIL] ${name}`);
    process.exit(r.status || 1);
  }
  console.log(`[PASS] ${name}`);
}
