#!/usr/bin/env node
// 在真插件里走一遍「我的资料」：上传、识别失败、扫描件、太大、没填 key、更换时逐条选、弹窗按 Esc。每种状态截图，逐条写过不过。
//
//   npm run try-profile -- [--no-build] [--light]
//
// 断网跑，Claude 的回答在浏览器里拦下来换成虚构的，不花钱。截图在 private/shot/16/。在 Claude Code 里跑要关掉沙箱。
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, until } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'); const out = join(root, 'private/shot/16'); mkdirSync(out, { recursive: true });
if (!process.argv.includes('--no-build')) { if (spawnSync('npx', ['wxt', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }).status) process.exit(1); }
const light = process.argv.includes('--light'); const resumes = join(root, 'tests/fixtures/resumes');
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '过    ' : '不过  '}${name}${detail === '' ? '' : `  → ${detail}`}`); };

const chrome = await launch(join(root, '.output/chrome-mv3'), { theme: light ? 'light' : 'dark' }, { size: '1280,900', hosts: 'MAP * ~NOTFOUND' });
try {
  const page = await chrome.open(`chrome-extension://${chrome.id}/manager.html#resume/zh`);
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const text = (of = '.page') => page.ev(`document.querySelector(${JSON.stringify(of)})?.innerText ?? ''`);
  const shot = async (name) => { await sleep(350); await page.shot(join(out, `${light ? 'light' : 'dark'}-${name}.png`)); };
  const click = async (name) => {
    const at = await page.ev(`(() => { const b = [...document.querySelectorAll('button, a')].filter(b => b.offsetParent && !b.disabled).findLast(b => b.textContent.trim() === ${JSON.stringify(name)} || b.getAttribute('aria-label') === ${JSON.stringify(name)}); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!at) throw new Error(`没有按钮：${name}`); for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, ...at); await sleep(200);
  };
  const type = async (label, value) => { await page.ev(`(() => { const e = document.querySelector('[aria-label=${JSON.stringify(label)}]'); e.focus(); e.select?.(); })()`); await page.send('Input.insertText', { text: value }); await sleep(80); };
  const press = async (key) => { for (const kind of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type: kind, key, code: key, windowsVirtualKeyCode: { Escape: 27, Enter: 13 }[key] }); await sleep(200); };
  await page.send('DOM.enable');
  const choose = async (file) => { const { root: doc } = await page.send('DOM.getDocument'); const { nodeId } = await page.send('DOM.querySelector', { nodeId: doc.nodeId, selector: 'input[type=file]' }); await page.send('DOM.setFileInputFiles', { nodeId, files: [file] }); };
  const card = () => text('[aria-label="简历文件"]'); const toast = (words) => until(async () => (await text('.toasts')).includes(words), 15000);
  const key = (value) => chrome.tools.ev(`chrome.storage.local.set({ settings: { apiKey: ${JSON.stringify(value)} } })`);
  const saved = () => chrome.tools.ev("chrome.storage.local.get('profile').then(r => r.profile ?? null)");

  // 拦下发给 Claude 的请求。hold：先不回，看识别中的样子
  let calls = 0; let mode = 'fail'; let release = () => {}; let fields = []; const tidied = [];
  await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.anthropic.com/*' }] });
  page.on('Fetch.requestPaused', async ({ requestId, request }) => {
    const headers = [{ name: 'access-control-allow-origin', value: '*' }, { name: 'access-control-allow-headers', value: '*' }];
    if (request.method === 'OPTIONS') return page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: headers });
    // 带图片的是「对照页面整理」那一次（任务单 22）：记下发了几页图，照原样一行一行回，不算在识别次数里
    const sent = request.postData ?? (request.hasPostData ? Buffer.from((await page.send('Fetch.getRequestPostData', { requestId })).postData, 'base64').toString() : '');
    let content = []; try { content = JSON.parse(sent).messages?.[0]?.content; } catch { /* 不是 JSON 就当普通请求 */ }
    const images = Array.isArray(content) ? content.filter((b) => b.type === 'image') : [];
    let answer;
    if (images.length) {
      tidied.push(images.map((b) => b.source?.data ?? ''));
      if (mode === 'fail') return page.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
      const rows = JSON.parse(content.find((b) => b.type === 'text').text).lines.split('\n').flatMap((l) => { const m = /^(\d+)\| (.*?)(?: ⟶ .*)?$/.exec(l); return m ? [{ from: [Number(m[1])], text: m[2], right: '' }] : []; });
      answer = { lines: rows, dropped: [] };
    } else {
      calls++;
      if (mode === 'fail') return page.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
      if (mode === 'hold') await new Promise((ok) => { release = ok; });
      answer = { fields };
    }
    const events = [['message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
      ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }], ['content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(answer) } }], ['content_block_stop', { index: 0 }],
      ['message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }], ['message_stop', {}]];
    const body = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`).join('');
    return page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [...headers, { name: 'content-type', value: 'text/event-stream' }], body: Buffer.from(body).toString('base64') });
  });

  await until(async () => (await card()).includes('上传中文简历')); await shot('1-blank');
  await choose(join(resumes, 'scanned-like.pdf')); check('扫描件：说明原因', await until(async () => (await card()).includes('扫描件'), 15000)); await shot('2-scanned');
  await choose(join(resumes, 'eng.zh.pdf')); check('没填 key：原文留下，指到设置', await until(async () => (await card()).includes('请先填写 API key'), 15000) && (await card()).includes('前往设置')); await shot('3-no-key');
  await key(['sk-ant-', 'x'.repeat(24)].join('')); await page.send('Page.reload'); await sleep(1500);
  await click('重新识别'); check('识别失败：说明原因', await until(async () => (await card()).includes('无法连接 Claude'), 60000)); await shot('4-failed');
  await click('添加语言'); await type('语言', '日语'); await click('保存'); check('识别失败时仍能手动填', await until(async () => (await text('[aria-label="语言"]')).includes('日语')));

  const { text: source } = (await saved()).resumes.zh; const rows = source.split('\n').map((l) => l.trim()).filter(Boolean);
  const f = (section, index, k, value, quote = value) => ({ section, index, key: k, value, quote });
  const find = (re) => re.exec(source)?.[1]; const mail = find(/([\w.]+@[\w.]+)/);
  fields = [f('basic', 0, 'name', rows[0]), ...(mail ? [f('basic', 0, 'email', mail)] : []), f('experience', 0, 'company', '云帆智能'), f('experience', 0, 'start', '2025.07'), f('experience', 0, 'end', '2025.10')].filter((x) => source.includes(x.value));
  mode = 'hold'; calls = 0; await click('重新识别'); await until(async () => (await card()).includes('正在识别简历')); await shot('5-reading');
  await page.ev("document.querySelectorAll('.more button').forEach(b => b.click())"); await until(() => calls > 0); release(); mode = 'ok';
  check('识别完填进去，手动加的还在', await toast('已从简历填入') && (await text('[aria-label="实习 / 工作经历"]')).includes('云帆智能') && (await text('[aria-label="语言"]')).includes('日语')); check('只识别一次', calls === 1, `${calls} 次`);
  check('没认出来的行列出来', (await page.ev("document.querySelectorAll('.missed li').length")) > 3); await shot('6-done');
  check('刷新后还在', await (async () => { await page.send('Page.reload'); await sleep(1500); return (await text('[aria-label="实习 / 工作经历"]')).includes('云帆智能'); })());

  await click('添加项目'); await type('项目名称', '抽样工具'); await press('Escape'); check('按 Esc 先问', (await text('dialog')).includes('有内容尚未保存')); await shot('7-unsaved');
  await press('Escape'); await press('Escape'); check('连按几次也不丢', await page.ev("document.querySelector('dialog')?.open && document.querySelector('[aria-label=\"项目名称\"]').value") === '抽样工具');
  for (const kind of ['mousePressed', 'mouseReleased']) await page.mouse(kind, 5, 5); check('点外面不关', await page.ev("!!document.querySelector('dialog')?.open"));
  await click('继续填写'); await click('保存'); check('保存后关掉、卡片上有', await until(async () => (await text('[aria-label="项目经历"]')).includes('抽样工具') && !await page.ev("!!document.querySelector('dialog')")));
  await click('删除抽样工具'); check('删除', !(await text('[aria-label="项目经历"]')).includes('抽样工具')); await click('撤销'); check('撤销', await until(async () => (await text('[aria-label="项目经历"]')).includes('抽样工具')));

  const big = join(chrome.work, 'big.pdf'); writeFileSync(big, Buffer.concat([readFileSync(join(resumes, 'eng.zh.pdf')), Buffer.alloc(11e6)]));
  await choose(big); check('更换时文件太大：不动资料', await until(async () => (await card()).includes('文件超过 10 MB'), 15000)); await page.ev('scrollTo(0, 0)'); await shot('8-too-big');
  // 换一份文字不同的：用另一份虚构简历，回答里的内容要在它的原文里找得到才算数
  const other = readFileSync(join(resumes, 'expected/data.zh.pdf.txt'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  fields = [f('basic', 0, 'name', other[0]), f('experience', 0, 'company', other.find((l) => /\d{4}\.\d{2}/.test(l) && /实习/.test(l))?.split(/\s+/)[0] ?? other[2])];
  await choose(join(resumes, 'data.zh.pdf'));
  const before = JSON.stringify(await saved()); check('更换：逐条问', await until(async () => (await text('dialog')).includes('处不同'), 20000)); await shot('9-review');
  check('没点更新前资料不动', JSON.stringify(await saved()) === before);
  await click('更新资料'); check('更新后，没选删的都在', await toast('资料已更新') && (await text('[aria-label="实习 / 工作经历"]')).includes('云帆智能'));
  await click('修改网申常用资料').catch(() => click('填写网申常用资料')); await shot('10-info'); await press('Escape'); check('没改过，按 Esc 直接关', !await page.ev("!!document.querySelector('dialog')"));
  await click('添加一段深度履历'); await shot('11-deep'); await click('取消');
  await click('添加实习或工作'); await shot('12-entry'); await click('取消');
  for (const width of [1024, 1440, 1920]) { await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(200); check(`${width} 宽没有横向滚动条`, await page.ev('document.documentElement.scrollWidth <= innerWidth')); if (width === 1024) await shot('13-1024'); }
  await page.send('Emulation.clearDeviceMetricsOverride', {});
  // 任务单 21：真插件里读 PDF 也记下每行靠右的那一截和加粗的字（marks.en.pdf 是插件模板排的虚构简历，地点、时间靠右，学校名、小标题加粗）
  mode = 'ok'; fields = [f('basic', 0, 'name', 'Mira Castell')];
  await page.ev("location.hash = '#resume/en'"); await until(async () => (await card()).includes('上传英文简历'), 15000);
  await choose(join(resumes, 'marks.en.pdf')); await until(async () => !!(await saved())?.resumes?.en, 20000);
  const en = (await saved())?.resumes?.en; const lines = (en?.text ?? '').split('\n').filter((l) => l.trim()); const at = (part) => en?.marks?.[lines.findIndex((l) => l.includes(part))];
  check('读 PDF：每行都记下原件上怎么摆', en?.marks?.length === lines.length);
  check('读 PDF：靠右的地点、时间', at('Lakeshore')?.right === 'Duluth, MN' && at('Northfield')?.right === 'Fargo, ND | 06/2023-09/2023');
  const pages = tidied.at(-1) ?? [];
  check('读 PDF：把每页画成图片给模型对照（任务单 22）', pages.length === 1 && pages[0].startsWith('/9j/') && pages[0].length > 30000, `${pages.length} 页，${Math.round((pages[0]?.length ?? 0) * 0.75 / 1024)} KB`);
  check('读 PDF：整理过的记下程序读的原文，行和摆法还对得上', typeof en?.read === 'string' && !en.warnings.some((w) => w.includes('没能对照页面')));
  check('读 PDF：加粗的学校名和小标题', at('Lakeshore')?.bold?.[0] === 'Lakeshore Polytechnic' && at('Modeling')?.bold?.[0] === 'Modeling & Tools:');
} finally { await chrome.close(); }
console.log(failed ? `\n${failed} 项不过` : '\n全部通过'); process.exit(failed ? 1 : 0);
