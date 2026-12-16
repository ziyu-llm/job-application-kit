#!/usr/bin/env node
// 拿真实岗位页试「收进我的投递」：真插件 + Chrome for Testing，点图标、点按钮，看收进来的岗位描述全不全、混没混进别的岗位。
//
//   npm run try-job -- [--out 目录] <网址> ...      或者 --list 文件（一行一个网址）
//
// 每一页打出：取了多少字、开头和结尾、网页上有但没取进来的行。全文存进 private/try-job/，要人看过才算数。
// 不填 API key，不调模型；只看公开网页，不登录、不投递。在 Claude Code 里跑要关掉沙箱。先 npm run build
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, until } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2); const after = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : null;
const out = resolve(after('--out') ?? join(root, 'private/try-job'));
const urls = [...args.filter((a) => /^https?:/.test(a)), ...(after('--list') ? readFileSync(after('--list'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => /^https?:/.test(l)) : [])];
if (!urls.length) { console.error('用法：npm run try-job -- <岗位页网址> ...'); process.exit(2); }
// 领英的用户协议禁止自动访问（docs/product.md 第 6 节「不做的」）
if (urls.some((url) => /(^|\.)linkedin\.com$/.test(new URL(url).hostname))) { console.error('领英不能自动访问，请从网址里去掉'); process.exit(2); }
mkdirSync(out, { recursive: true });
const chrome = await launch(join(root, '.output/chrome-mv3'), { packs: [], settings: { apiKey: null }, overlay: true, theme: 'dark' }, { size: '1280,1000' });
await sleep(800);
const squash = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const rows = [];
for (const [i, url] of urls.entries()) {
  const row = { i, host: new URL(url).host, got: 0, shown: '' }; rows.push(row);
  try {
    await chrome.tools.ev('chrome.storage.local.set({ packs: [] })');
    const tab = await chrome.open(url, true); await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await chrome.icon(tab);
    const says = async () => (await chrome.overlay(tab))?.ev("document.querySelector('.popb').innerText.replace(/\\s+/g, ' ')");
    // 能收了就点；一直收不了的等 15 秒，记下浮窗说什么
    const can = await until(async () => (await chrome.overlay(tab)).ev("[...document.querySelectorAll('button')].some((b) => b.textContent === '收进我的投递' && !b.disabled)"), 15000);
    row.shown = await says() ?? '浮窗没打开';
    if (can) {
      await sleep(1500); await until(() => chrome.press(tab, '收进我的投递'));
      const job = await until(async () => (await chrome.tools.ev("chrome.storage.local.get('packs')")).packs?.[0]);
      const page = await tab.ev('document.body.innerText'); const text = job?.jd.text ?? ''; const whole = squash(text);
      const missed = page.split('\n').map((l) => l.trim()).filter((l) => l.length > 24 && !whole.includes(squash(l)));
      Object.assign(row, { got: text.length, page: page.length, role: job?.role, company: job?.company, missed: missed.length });
      writeFileSync(join(out, `${i}.txt`), `${job?.jd.url}\n岗位名「${job?.role}」公司「${job?.company}」\n\n===== 取到的\n${text}\n\n===== 网页上有、没取进来的长句\n${missed.join('\n')}\n`);
      const lines = text.split('\n'); row.head = lines.slice(0, 2).join(' / ').slice(0, 90); row.tail = lines.at(-1).slice(0, 60);
    }
    writeFileSync(join(out, `${i}.png`), Buffer.from((await tab.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await tab.close();
  } catch (error) { row.shown = `出错：${error.message.slice(0, 120)}`; }
  console.log(`${String(i).padStart(2)} ${row.host}  ${row.got ? `取到 ${row.got} 字 / 整页 ${row.page}，没取的长句 ${row.missed}，岗位名「${row.role}」公司「${row.company}」\n     ${row.head}\n     … ${row.tail}` : `没有收：「${row.shown.slice(0, 80)}」`}`);
}
console.log(`\n${urls.length} 页，收了 ${rows.filter((r) => r.got).length} 页。全文在 ${out}，逐页看过再下结论`);
if (chrome.problems.length) console.log('插件后台报错：', chrome.problems);
await chrome.close(); process.exit(0);
