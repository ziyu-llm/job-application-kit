import { defineConfig } from 'vitest/config';

// 只给 scripts/shot-extension.mjs 用：平时的 npm test 不会跑到它。
export default defineConfig({
  test: { include: ['scripts/shot/make-seed.ts'], silent: false },
});
