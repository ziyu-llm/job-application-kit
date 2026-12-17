#!/usr/bin/env node
// 在真插件里试「从 v0.2 覆盖升级」：装 v0.2 的安装包 → 灌 v0.2 格式的虚构数据和一个假 key → 原地换成现在打包出来的插件、
// 像 Chrome 更新插件那样重新加载 → 核对存着的数据一个字没变、主页面读得出来、点图标开的是浮窗。逐条写过不过。
//
//   npm run try-upgrade -- [--no-build] [--old <v0.2 的插件目录>]
//
// 换插件的办法：Chrome 开着时原地换掉插件文件，再从同一个目录重新加载，和在 chrome://extensions 点 ↻ 一样，插件 id 和存着的数据都留着。
// 不能关掉 Chrome 换文件再开：Chrome 会接着跑缓存里的旧后台代码，测出来的不是真升级。
// v0.2 的插件默认用 .output/job-application-kit-0.2.0-chrome（v0.2 打包留下的，不要删）。数据是 tests/fixtures/backups/v0.2.backup.json，
// 全是虚构的。断网，不花钱。截图在 private/shot/13/。在 Claude Code 里跑要关掉沙箱。
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { launch, sleep, until } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'); const out = join(root, 'private/shot/13'); mkdirSync(out, { recursive: true });
const args = process.argv.slice(2);
const old = resolve(args.includes('--old') ? args[args.indexOf('--old') + 1] : join(root, '.output/job-application-kit-0.2.0-chrome'));
const now = join(root, '.output/chrome-mv3');
if (!existsSync(join(old, 'manifest.json'))) { console.error(`没有 v0.2 的插件：${old}`); process.exit(2); }
if (!args.includes('--no-build') && spawnSync('npx', ['wxt', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }).status) process.exit(1);
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '过    ' : '不过  '}${name}${ok || detail === '' ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

// v0.2 存的东西：资料（含中英文简历原文）、岗位、设置里的 key、新岗位。v0.2 还没有单独存的简历文件
const backup = JSON.parse(readFileSync(join(root, 'tests/fixtures/backups/v0.2.backup.json'), 'utf8')).data;
const today = new Date().toLocaleDateString('sv');
const radar = {
  seen: { 'NVIDIA:u1': today, 'Intel:u2': today },
  jobs: [
    { id: 'NVIDIA:u1', company: 'NVIDIA', title: 'Applied Scientist Intern', location: 'China, Shanghai', postedOn: today, url: 'https://example.com/u1' },
    { id: 'Intel:u2', company: 'Intel', title: 'AI Software Engineer', location: 'PRC, Beijing', postedOn: today, url: 'https://example.com/u2' },
  ],
  dismissed: ['Intel:u2'],
  scores: Object.fromEntries(['NVIDIA:u1', 'Intel:u2'].map((id) => [id, {
    dimensions: [{ dimension: 'skills', score: 78 }, { dimension: 'experience', score: 66 }, { dimension: 'education', score: 85 }, { dimension: 'domain', score: 72 }],
    aiRelated: true, newGradOk: true, category: 'tech', reason: '岗位做模型评测，和资料里的评测项目对得上。', summary: '负责大模型的离线评测和数据分析。', scoredAt: `${today}T08:00:00.000Z`,
  }])),
};
const seed = { profile: backup.profile, packs: backup.packs, settings: { apiKey: 'sk-ant-fake-upgrade-0000' }, radar };

const server = createServer((_request, reply) => { reply.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); reply.end('<!doctype html><meta charset="utf-8"><title>普通网页</title><p>一个普通网页。</p>'); });
await new Promise((ok) => server.listen(0, ok)); const base = `http://localhost:${server.address().port}`;
const chrome = await launch(old, seed, { size: '1280,900', hosts: 'MAP * ~NOTFOUND , EXCLUDE localhost' });
try {
  let tools = chrome.tools; const ext = join(chrome.work, 'ext');
  check('装上的是 v0.2', (await tools.ev('chrome.runtime.getManifest().version')) === '0.2.0');
  check('v0.2 有侧边栏权限（升级前）', (await tools.ev('chrome.runtime.getManifest().permissions')).includes('sidePanel'));
  check('v0.2 读得到灌进去的数据', isDeepStrictEqual(await tools.ev('chrome.storage.local.get("packs").then(r => r.packs)'), seed.packs));

  for (const name of readdirSync(ext)) if (name !== 'tools.html') rmSync(join(ext, name), { recursive: true, force: true });
  cpSync(now, ext, { recursive: true });
  const { id } = await chrome.raw('Extensions.loadUnpacked', { path: ext });
  check('插件 id 没变', id === chrome.id, id);
  check('跑的是新的后台代码（点图标开浮窗的那段在）', !!await until(async () => (await chrome.worker()).ev('chrome.action.onClicked.hasListeners()'), 10000));
  // 重新加载会关掉插件自己的页面，再开一个
  tools = await chrome.open(`chrome-extension://${chrome.id}/tools.html`);
  const manifest = await tools.ev('chrome.runtime.getManifest()');
  check('升级后是 0.3.0', manifest.version === '0.3.0', manifest.version);
  check('权限：去掉了 sidePanel，只多了 unlimitedStorage', isDeepStrictEqual([...manifest.permissions].sort(), ['scripting', 'storage', 'unlimitedStorage']), manifest.permissions);
  check('能访问的网站没变（<all_urls>）', isDeepStrictEqual(manifest.host_permissions, ['<all_urls>']), manifest.host_permissions);
  check('manifest 里没有侧边栏', !manifest.side_panel && !JSON.stringify(manifest).includes('sidepanel'));
  check('工具栏提示是 IntoAI', manifest.action?.default_title === '打开 IntoAI', manifest.action?.default_title);

  const stored = await tools.ev('chrome.storage.local.get(null)');
  for (const key of ['profile', 'packs', 'settings', 'radar']) check(`升级后「${key}」一个字没变`, isDeepStrictEqual(stored[key], seed[key]));
  check('没有多写别的东西', Object.keys(stored).filter((key) => !(key in seed)).length === 0, Object.keys(stored).filter((key) => !(key in seed)));

  // 主页面读得出来
  const main = await chrome.open(`chrome-extension://${chrome.id}/manager.html#jobs`);
  const text = () => main.ev('document.body.innerText');
  const companies = backup.packs.map((p) => p.company).filter(Boolean);
  check('主页面「我的投递」列出 v0.2 的岗位', !!await until(async () => { const t = await text(); return companies.every((c) => t.includes(c)); }, 10000), companies);
  await main.shot(join(out, 'upgrade-jobs.png'));
  await main.ev("location.hash = '#key'"); await sleep(800);
  check('设置里认得 v0.2 的 key（只显示开头）', !!await until(async () => (await text()).includes('sk-ant-'), 5000) && !(await text()).includes('fake-upgrade-0000'));
  await main.shot(join(out, 'upgrade-key.png'));
  await main.ev("location.hash = '#resume'"); await sleep(800);
  const name = backup.profile.fields.find((f) => f.section === 'basic' && f.key === 'name' && f.lang === 'zh')?.value;
  check('我的资料读得出 v0.2 的资料', !!name && !!await until(async () => (await text()).includes(name), 5000), name);
  await main.shot(join(out, 'upgrade-me.png'));
  await main.ev("location.hash = '#radar'"); await sleep(800);
  check('新岗位还在，不感兴趣的仍不显示', !!await until(async () => { const t = await text(); return t.includes('Applied Scientist Intern') && !t.includes('AI Software Engineer'); }, 5000));
  await main.shot(join(out, 'upgrade-radar.png'));

  // 点图标开浮窗，不是侧边栏
  const page = await chrome.open(`${base}/plain`); await chrome.icon(page);
  check('点图标在网页上开浮窗', !!await until(() => chrome.overlay(page), 8000));
  await sleep(800); await page.shot(join(out, 'upgrade-overlay.png'));
  check('数据在升级后、打开各页后仍没变', isDeepStrictEqual((await tools.ev('chrome.storage.local.get(["profile", "packs", "settings", "radar"])')), { profile: seed.profile, packs: seed.packs, settings: seed.settings, radar: seed.radar }));
  check('页面没有报错', chrome.problems.length === 0, chrome.problems.slice(0, 3));
} finally { await chrome.close(); server.close(); }
console.log(failed ? `\n${failed} 项不过` : '\n全部通过');
process.exit(failed ? 1 : 0);
