#!/usr/bin/env node
// 用插件自己的读取代码读一份简历（Word 或 PDF），打出读到的每一行；PDF 另外存一份每块字的位置。
// 修「简历读出来不对」时第一步先跑它：看真文件的排版，不要照截图猜。
//
//   npm run read-resume -- <简历文件> [输出目录]
//
// 输出目录默认 private/read-resume/（不提交）。真简历读出来的东西只放在这里或 scratchpad，
// 不进测试、不进提交；测试里可以用量到的位置数字，文字要另写虚构的。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [file, outDir] = process.argv.slice(2);
if (!file) {
  console.error('用法：npm run read-resume -- <简历文件> [输出目录]');
  process.exit(2);
}
const abs = resolve(process.cwd(), file);
if (!existsSync(abs)) {
  console.error(`找不到文件：${abs}`);
  process.exit(2);
}

const run = spawnSync(
  'npx',
  ['vitest', 'run', '--config', 'scripts/read-resume/vitest.config.ts', '--reporter=dot', '--disableConsoleIntercept'],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, RESUME_FILE: abs, ...(outDir ? { OUT_DIR: resolve(process.cwd(), outDir) } : {}) },
  },
);
process.exit(run.status ?? 1);
