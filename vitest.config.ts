import { configDefaults, defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

// https://wxt.dev/guide/essentials/unit-testing
export default defineConfig({
  plugins: [WxtVitest({ dev: { server: { port: 3000, strictPort: true } } })],
  // private/ 放本机私人文件（不提交），不当成项目代码
  test: { setupFiles: ['tests/setup.ts'], exclude: [...configDefaults.exclude, 'private/**'] },
});
