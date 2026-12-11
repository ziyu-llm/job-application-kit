import { defineConfig } from 'wxt';

// https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Job Application',
    permissions: ['sidePanel', 'storage'],
    // 岗位雷达：从管理页直接请求 NVIDIA、Intel 的公开招聘接口（Workday）和 Apple 招聘页，见 docs/tech.md 第 8 节
    host_permissions: ['https://nvidia.wd5.myworkdayjobs.com/*', 'https://intel.wd1.myworkdayjobs.com/*', 'https://jobs.apple.com/*'],
    // 工具栏图标：background 里设置了「点图标打开侧边栏」，需要 action 才有可点的图标
    action: { default_title: '打开 Job Application 侧边栏' },
  },
});
