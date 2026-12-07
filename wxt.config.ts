import { defineConfig } from 'wxt';

// https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Job Application',
    permissions: ['sidePanel', 'storage'],
    // 工具栏图标：background 里设置了「点图标打开侧边栏」，需要 action 才有可点的图标
    action: { default_title: '打开 Job Application 侧边栏' },
  },
});
