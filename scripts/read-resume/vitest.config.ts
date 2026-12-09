import { defineConfig } from 'vitest/config';

// 只给 scripts/read-resume.mjs 用：平时的 npm test 不会跑到探针。
export default defineConfig({
  test: {
    include: ['scripts/read-resume/probe.ts'],
    // 探针用 console.log 交结果，不要吞掉
    silent: false,
    testTimeout: 60_000,
  },
});
