import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

// https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  hooks: {
    // 许可证跟着插件一起发：打包时把根目录的 LICENSE 放进去
    'build:publicAssets': (_, files) => {
      files.push({ absoluteSrc: resolve('LICENSE'), relativeDest: 'LICENSE.txt' });
    },
  },
  manifest: {
    name: 'Job Application',
    // scripting：装好或更新插件时已经开着的网页里没有读取脚本，侧边栏用它补放，见 docs/tech.md 第 3 节
    // unlimitedStorage：简历文件存在本机，每个岗位还能各存一份，默认的 10 MB 不够
    permissions: ['sidePanel', 'storage', 'unlimitedStorage', 'scripting'],
    // 补放脚本要有网页的访问权（网页脚本本来就对所有网站生效，权限提示不变）；
    // 岗位雷达从管理页直接请求 NVIDIA、Intel、Apple 的招聘网站也靠它，见 docs/tech.md 第 8 节
    host_permissions: ['<all_urls>'],
    // 工具栏图标：background 里设置了「点图标打开侧边栏」，需要 action 才有可点的图标
    action: { default_title: '打开 Job Application 侧边栏' },
  },
});
