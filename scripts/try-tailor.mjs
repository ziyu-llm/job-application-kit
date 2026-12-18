#!/usr/bin/env node
// 在真插件里走一遍「改简历」：采用和撤销、虚线、打字和输入法、两个页面同时改、预览和导出、各种出错的样子。逐条写过不过，每种状态截图。
//
//   npm run try-tailor -- [--no-build] [--light]
//
// 断网跑，Claude 的回答在浏览器里拦下来换成虚构的，不花钱。截图和导出的 PDF 在 private/shot/18/。在 Claude Code 里跑要关掉沙箱。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch, sleep, until } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'); const out = join(root, 'private/shot/18'); mkdirSync(out, { recursive: true });
if (!process.argv.includes('--no-build')) { if (spawnSync('npx', ['wxt', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }).status) process.exit(1); }
const light = process.argv.includes('--light');
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '过    ' : '不过  '}${name}${detail === '' ? '' : `  → ${detail}`}`); };

// 虚构人物和岗位
const work = mkdtempSync(join(tmpdir(), 'intoai-tailor-')); const entry = join(work, 'seed.ts');
writeFileSync(entry, `import { resumeOf as composeResume } from '${root}/src/contracts'; import { pivot as data } from '${root}/tests/fixtures/personas/pivot';
const lines = composeResume(data, 'zh').sections.flatMap(s => s.items).filter(i => i.kind === 'bullet').map(i => i.text);
export { data as profile, lines }; export const en = composeResume(data, 'en').sections.flatMap(s => s.items).filter(i => i.kind === 'bullet').map(i => i.text);
export { layoutDraft, layoutDraftZh } from '${root}/tests/fixtures/layout-draft';
export const zhOnly = { ...data, resumes: { zh: data.resumes.zh }, fields: data.fields.filter(f => f.lang !== 'en') };`);
const bundle = await build({ root, configFile: false, logLevel: 'error', build: { write: false, lib: { entry, formats: ['es'] } } });
const seedFile = join(work, 'seed.mjs'); writeFileSync(seedFile, [bundle].flat()[0].output[0].code); const seed = await import(seedFile);
const change = (n, before, after, more = {}) => ({ id: `c${n}`, before, reason: '岗位描述看重这一点，把做法和结果放在同一句里。', after: after === null ? null : { id: `tailor:c${n}`, text: after, kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: before }], placeholder: null }, ...more });
const [a, b, c] = seed.lines; const last = seed.lines.at(-1);
const changes = [change(0, a, `新写法：${a}`, { suggestions: ['抽检的样本量。'] }), change(1, b, null), change(2, last, `改后：${last}`)];
const tailoring = (list = changes, lang = 'zh') => ({ lang, createdAt: '2026-12-16T10:00:00Z', resumeImportedAt: '', perChange: true, basis: 'entries', changes: list });
const job = (id, more = {}) => ({ id, company: '栖桐科技', role: 'AI 应用开发工程师', lang: 'zh', stage: 'applying', createdAt: '2026-12-10T00:00:00Z', jd: { id: `jd:${id}`, kind: 'jd', lang: 'zh', text: '负责大模型应用的效果评测。' }, interviewNotes: [], ...more });
const jobs = [job('main', { tailoring: tailoring() }), job('blank'), job('en', { lang: 'en' }), job('en2', { lang: 'en' }), job('none', { tailoring: tailoring([]) }), job('layout', { lang: 'en', resumeDraft: seed.layoutDraft }), job('layoutzh', { resumeDraft: seed.layoutDraftZh }), job('old', { tailoring: tailoring([...changes, change(3, '早就删掉的一句', 'x')]) })];

const chrome = await launch(join(root, '.output/chrome-mv3'), { theme: light ? 'light' : 'dark', profile: seed.profile, packs: jobs, settings: { apiKey: ['sk-ant-', 'x'.repeat(24)].join('') } }, { size: '1440,900', hosts: 'MAP * ~NOTFOUND' });
try {
  const url = (id) => `chrome-extension://${chrome.id}/manager.html#tailor/${id}`;
  const downloads = join(work, 'dl'); mkdirSync(downloads); await chrome.raw('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const use = async (page) => {
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await page.send('Runtime.enable');
    const ev = page.ev; const size = (w, h = 900) => page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await size(1440);
    const at = (find) => ev(`(() => { const e = ${find}; if (!e) return null; const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) e.scrollIntoView({ block: 'center', behavior: 'instant' }); const q = e.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2, q.x, q.right]; })()`);
    const press = async (p) => { for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, p[0], p[1]); await sleep(150); };
    const button = (name) => `[...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.disabled).findLast(b => b.textContent.trim() === ${JSON.stringify(name)} || b.getAttribute('aria-label') === ${JSON.stringify(name)})`;
    const line = (words) => `[...document.querySelectorAll('.a4 .e')].find(e => e.textContent.includes(${JSON.stringify(words)}))`;
    return { ...page, ev, size, line,
      click: async (name) => { const p = await at(button(name)); if (!p) throw new Error(`没有按钮：${name}`); await press(p); },
      tool: async (words, name) => { const p = await at(`${line(words)}.closest('.r')`); await page.mouse('mouseMoved', p[0], p[1], 0); await press(await at(`${line(words)}.closest('.r').querySelector('[aria-label=${JSON.stringify(name)}]')`)); },
      point: async (words) => { const p = await at(line(words)); if (!p) throw new Error(`纸上没有：${words}`); await press([p[2] + 6, p[1]]); },
      // 开头的小标题加粗时，一句里有两段文字
      caret: (offset) => ev(`(() => { const e = document.activeElement; const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let left = ${offset}; let last = null; for (let n = w.nextNode(); n; n = w.nextNode()) { last = n; if (left <= n.length) return getSelection().collapse(n, left); left -= n.length; } getSelection().collapse(last ?? e, last ? last.length : 0); })()`),
      where: () => ev(`(() => { const s = getSelection(); const r = s.getRangeAt(0).cloneRange(); r.setStart(document.activeElement, 0); return [document.activeElement.textContent, r.toString().length]; })()`),
      type: async (text) => { await page.send('Input.insertText', { text }); await sleep(40); },
      key: async (key, modifiers = 0) => { const code = { Enter: 13, Backspace: 8, Escape: 27, Tab: 9, z: 90 }[key]; for (const type of [key === 'Enter' ? 'keyDown' : 'rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key, code: key === 'z' ? 'KeyZ' : key, windowsVirtualKeyCode: code, modifiers, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}), ...(key === 'Backspace' && type === 'rawKeyDown' ? { commands: ['deleteBackward'] } : {}) }); await sleep(90); },
      lines: () => ev("[...document.querySelectorAll('.a4 .tx')].map(e => e.textContent)"), marks: () => ev("document.querySelectorAll('.a4 .sgd').length"), text: (of = '.tailor') => ev(`document.querySelector(${JSON.stringify(of)})?.innerText ?? ''`),
      go: async (id) => { await page.send('Page.navigate', { url: 'about:blank' }); await until(() => ev("location.href === 'about:blank' && document.readyState === 'complete'")); await page.send('Page.navigate', { url: url(id) }); await until(() => ev("!!document.querySelector('.tailor')")); await ev('document.fonts.ready.then(() => 1)'); await sleep(350); },
      shot: async (name) => { await sleep(300); await page.shot(join(out, `${light ? 'light' : 'dark'}-${name}.png`)); },
      wire: () => ev(`(() => { const p = document.querySelector('.wire path'); const svg = document.querySelector('.wire'); const row = document.querySelector('.a4 .cur'); const card = document.querySelector('.sgc'); if (svg.style.display === 'none' || !row || !card) return { hit: false };
        const o = svg.getBoundingClientRect(); const L = p.getTotalLength(); const s = p.getPointAtLength(0); const e = p.getPointAtLength(L); const r = row.getBoundingClientRect(); const k = card.getBoundingClientRect();
        return { id: row.dataset.change, L, hit: Math.abs(s.y + o.top - (r.top + r.height / 2)) < 2 && s.x + o.left >= r.right && s.x + o.left < r.right + 90 && Math.abs(e.x + o.left - k.left) < 2 && e.y + o.top > k.top && e.y + o.top < k.bottom }; })()`),
    };
  };
  const storedJob = (id) => chrome.tools.ev(`chrome.storage.local.get('packs').then(r => r.packs.find(p => p.id === '${id}'))`);
  const read = async (bytes) => { const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise; let text = ''; for (let n = 1; n <= doc.numPages; n++) for (const item of (await (await doc.getPage(n)).getTextContent()).items) text += item.str ?? ''; return text.replace(/[\s|•]+/g, ''); };
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const exported = async (words) => { const before = readdirSync(downloads); await page.click(words); const name = await until(() => readdirSync(downloads).find(f => !before.includes(f) && f.endsWith('.pdf')), 8000); if (!name) throw new Error('没有下载到 PDF'); await sleep(150); const bytes = readFileSync(join(downloads, name)); rmSync(join(downloads, name)); return { name, bytes }; };
  // 纸面和 PDF 版式一样：PDF 第一页上姓名、联系方式第一行、各段标题的基线离纸顶多远，和纸面上的差不超过 1pt；标题离左边的距离差不超过 0.5pt（pt 是 A4 纸上的）
  const sameLayout = async (name, bytes) => {
    const pdf = await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(1); const H = pdf.view[3];
    const items = (await pdf.getTextContent()).items.filter(i => i.str.trim()).map(i => ({ size: Math.hypot(i.transform[2], i.transform[3]), y: H - i.transform[5], x: i.transform[4] }));
    const top = items.find(i => Math.abs(i.size - 16) < 0.2); const contact = items.filter(i => i.y > top.y + 1).sort((p, q) => p.y - q.y)[0];
    // 姓名、联系方式、每个段标题，和段标题下面第一行字（看横线下面空得一样不一样）
    const titles = items.filter(i => Math.abs(i.size - 12) < 0.2 && items.some(x => x.y > i.y + 1)); const under = titles.map(t => items.filter(i => i.y > t.y + 1).sort((p, q) => p.y - q.y)[0]);
    const want = [top, contact, ...titles, ...under];
    // 纸面上的基线：放一个零高的小块进去量
    const got = await page.ev("(() => { const a = document.querySelector('.a4').getBoundingClientRect(); const k = a.width / 595.28; const hs = [...document.querySelectorAll('.a4 h4')]; return [document.querySelector('.a4 h2'), document.querySelector('.a4 .ct'), ...hs, ...hs.map(h => h.nextElementSibling.querySelector('.e'))].map(h => { const m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0'; h.prepend(m); const b = m.getBoundingClientRect(); m.remove(); return { y: (b.bottom - a.top) / k, x: (b.left - a.left) / k }; }); })()");
    // 纸面上各段都量了，PDF 只量第一页：标题下第一行按段对齐
    const paperHs = (got.length - 2) / 2; const pair = [...got.slice(0, 2 + titles.length), ...got.slice(2 + paperHs, 2 + paperHs + titles.length)];
    const off = want.map((w, i) => Math.abs(w.y - pair[i].y)); const left = Math.abs(want[2].x - pair[2].x);
    check(`${name}：纸面和 PDF 版式一样（姓名、联系方式、各段标题和标题下第一行的位置差 ≤ 1pt，左边距差 ≤ 0.5pt）`, titles.length > 1 && Math.max(...off) <= 1 && left <= 0.5, `PDF 第一页 ${titles.length} 个标题，位置差最多 ${Math.max(...off).toFixed(2)}pt，左边距差 ${left.toFixed(2)}pt${Math.max(...off) > 1 ? `；PDF ${want.map(g => g.y.toFixed(1))} 纸面 ${pair.map(g => g.y.toFixed(1))}` : ''}`);
  };
  // 经历标题行每一格（左边一两行，右边时间、地点）：PDF 里同样的字，基线差不超过 1pt；左边的左端、右边的右端差不超过 0.5pt
  const sameHeads = async (name, bytes) => {
    const pdf = await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(1); const H = pdf.view[3];
    const items = (await pdf.getTextContent()).items.filter(i => i.str.trim()).map(i => ({ str: i.str.trim(), y: H - i.transform[5], x: i.transform[4], right: i.transform[4] + i.width }));
    const cells = await page.ev("(() => { const a = document.querySelector('.a4').getBoundingClientRect(); const k = a.width / 595.28; return [...document.querySelectorAll('.a4 .r.en .e')].filter(e => e.textContent.trim()).map(e => { const m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0'; e.prepend(m); const b = m.getBoundingClientRect(); m.remove(); const r = e.getBoundingClientRect(); return { text: e.textContent.trim(), right: !!e.closest('.rt'), y: (b.bottom - a.top) / k, x: (r.left - a.left) / k, end: (r.right - a.left) / k }; }); })()");
    const bad = []; let n = 0;
    for (const c of cells) {
      const hit = items.find(i => i.str.startsWith(c.text) || c.text.startsWith(i.str)); if (!hit) { bad.push(`PDF 里没有「${c.text}」`); continue; } n++;
      const dx = c.right ? Math.abs(hit.right - c.end) : Math.abs(hit.x - c.x); const dy = Math.abs(hit.y - c.y);
      if (dy > 1 || dx > 0.5) bad.push(`「${c.text}」上下差 ${dy.toFixed(2)}pt、${c.right ? '右端' : '左端'}差 ${dx.toFixed(2)}pt`);
    }
    check(`${name}：经历标题行每一格（职位、公司、时间、地点）纸面和 PDF 位置一样`, n > 0 && !bad.length, bad.length ? bad.join('；') : `量了 ${n} 格`);
  };
  const paperText = () => page.ev("[...document.querySelectorAll('.a4 h2 .e, .a4 .ct .e, .a4 h4, .a4 .r .e, .a4 .r .sp')].map(e => e.textContent).join('')").then(t => t.replace(/[\s|•]+/g, ''));

  // ---- 建议和虚线
  const page = await use(await chrome.open(url('main'))); const asked = []; page.on('Page.javascriptDialogOpening', ({ type }) => { asked.push(type); void page.send('Page.handleJavaScriptDialog', { accept: true }); }); await page.go('main'); await page.shot('1-start');
  check('3 条建议标在句子上，卡片只有一张', await page.marks() === 3 && await page.ev("document.querySelectorAll('.sgc').length") === 1);
  const w = await page.wire(); check('虚线两头接在句子和卡片上', w.hit, JSON.stringify(w));
  await page.ev("scrollTo({ top: 300, behavior: 'instant' })"); await sleep(200); const w2 = await page.wire(); check('滚动后仍接着，长度跟着变', w2.hit && w2.L !== w.L, `${w.L | 0} → ${w2.L | 0}`);
  await page.size(1440, 200); await page.ev("[...document.querySelectorAll('.a4 .sgd')].at(-1).scrollIntoView({ block: 'center', behavior: 'instant' })"); await sleep(400); const w3 = await page.wire(); check('那句滚出屏幕，换成看得见的那条', w3.hit && w3.id === 'c2', w3.id); await page.shot('2-scrolled'); await page.size(1440);
  await page.ev("scrollTo({ top: 0, behavior: 'instant' })"); await page.point(a); await page.caret(1e9); await page.type('，再补一段很长的说明，长到这一句会多占一行，用来看虚线跟不跟'); await sleep(200); check('改字改到换行，虚线跟着', (await page.wire()).hit); await page.shot('3-edited');
  for (const width of [1180, 1000]) { await page.size(width); await sleep(250); check(`宽 ${width}：虚线接着，没有横向滚动`, (await page.wire()).hit && await page.ev('document.documentElement.scrollWidth <= innerWidth')); } await page.shot('4-w1000');
  await page.size(760); await sleep(250); check('宽 760：卡片在底部，不画线', await page.ev("(() => { const r = document.querySelector('.sgc').getBoundingClientRect(); return Math.abs(innerHeight - r.bottom - 12) < 3 && getComputedStyle(document.querySelector('.wire')).display === 'none' && document.documentElement.scrollWidth <= innerWidth; })()")); await page.shot('5-w760'); await page.size(1440);
  const edited = (await page.lines())[await page.ev("[...document.querySelectorAll('.a4 .tx')].findIndex(e => e.textContent.includes('再补一段很长的说明'))")];
  await page.click('采用'); check('手动改过再采用：高亮马上消失、没有删除线', await page.marks() === 2 && (await page.lines()).includes(`新写法：${a}`) && !await page.ev("!!document.querySelector('.a4 del')")); await page.shot('6-accepted'); await page.key('z', 4); check('刚点完采用按 ⌘Z 也能退回', await page.marks() === 3); await page.click('采用');
  await page.click('撤销'); check('撤销：回到手动改的那句', (await page.lines()).includes(edited) && await page.marks() === 3);
  await page.point(a); await page.click('采用'); await page.tool(`新写法：${a}`, '重新查看建议'); check('重新查看建议', await page.marks() === 3 && (await page.wire()).id === 'c0');
  for (const name of ['不采用', '采用', '采用']) await page.click(name); await sleep(900); check('全部处理完：没有残留', await page.marks() === 0 && !(await page.lines()).includes(b) && (await page.text()).includes('3 条建议已处理完') && await page.ev("document.querySelector('.wire').style.display") === 'none'); await page.ev("scrollTo({ top: 0, behavior: 'instant' })"); await page.shot('7-done'); await page.click('恢复已删除的句子'); check('采用删句后能找回来', (await page.lines()).includes(b) && await page.marks() === 1); await page.click('采用'); await sleep(500);

  // ---- 打字
  await page.go('blank'); check('都存好了，离开时不问', asked.length === 0, asked.join()); await page.shot('8-not-generated');
  await page.point(b); await page.caret(3); await page.type('插入'); let [text, offset] = await page.where(); check('中间打字，光标不跳', text.slice(3, 5) === '插入' && offset === 5, `${offset}`); await sleep(700); check('存完以后光标还在', (await page.where())[1] === 5);
  await page.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 }); await sleep(450); await page.send('Input.imeSetComposition', { text: 'nihao', selectionStart: 5, selectionEnd: 5 }); await sleep(450); await page.send('Input.insertText', { text: '你好' }); await sleep(100);
  [text, offset] = await page.where(); check('中文输入法：打到一半自动存过，上屏没有重复、光标在后面', text.slice(3, 7) === '插入你好' && !text.includes('ni') && offset === 7, text.slice(0, 12));
  await page.ev(`(() => { const d = new DataTransfer(); d.setData('text/plain', '第一行\\n  第二行'); d.setData('text/html', '<b>第一行</b><br><i>第二行</i>'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await sleep(100);
  check('粘贴带格式的多行文字：只留文字，并成一行', (await page.where())[0].includes('你好第一行 第二行') && !await page.ev("!!document.activeElement.querySelector(':not(b)')"));
  await page.key('z', 4); check('⌘Z 撤销', !(await page.lines()).some(l => l.includes('第一行'))); for (let n = 0; n < 12 && !(await page.lines()).includes(b); n++) await page.key('z', 4); check('一直撤销能回到最开始', (await page.lines()).includes(b)); await page.key('z', 12); check('⇧⌘Z 重做', !(await page.lines()).includes(b));
  const count = (await page.lines()).length; await page.point(c); await page.caret(4); await page.key('Enter'); let all = await page.lines(); check('句中回车分成两句，光标在下一句开头', all.length === count + 1 && all.includes(c.slice(0, 4)) && (await page.where()).join() === `${c.slice(4)},0`); await page.key('Backspace'); all = await page.lines(); check('句首退格并回去', all.includes(c) && (await page.where())[1] === 4);
  await page.caret(1e9); await page.key('Enter'); await page.type('新加的一句'); check('句尾回车加一句', (await page.lines()).includes('新加的一句')); await page.tool('新加的一句', '删除这一句'); check('删一句', !(await page.lines()).includes('新加的一句')); await page.click('撤销'); check('能撤销', (await page.lines()).includes('新加的一句'));

  // ---- 草稿、两个页面
  await page.point('新加的一句'); await page.caret(1e9); await page.type('，没存完就刷新'); await page.send('Page.reload'); await sleep(1500); check('刚改完马上刷新，草稿还在', (await page.lines()).includes('新加的一句，没存完就刷新'));
  const other = await use(await chrome.open(url('blank'))); await other.go('blank'); await page.point(a); await page.caret(0); await page.type('甲页'); await other.point(last); await other.caret(0); await other.type('乙页'); await sleep(1300);
  const both = [await page.lines(), await other.lines()]; check('两个页面同时改：两边都留着', both.every(l => l.some(x => x.startsWith('甲页')) && l.some(x => x.startsWith('乙页'))) && JSON.stringify((await storedJob('blank')).resumeDraft).match(/甲页|乙页/g).length === 2); await other.close();

  // ---- 预览、导出
  const one = await exported('导出 PDF'); check('文件名：姓名_公司.pdf', /^.+_栖桐科技\.pdf$/.test(one.name)); writeFileSync(join(out, 'export.zh.pdf'), one.bytes);
  check('PDF 和纸面逐字一样', await read(one.bytes) === await paperText()); await sameLayout('中文', one.bytes); const kept = await storedJob('blank'); const file = await chrome.tools.ev(`chrome.storage.local.get('resumeFile:${kept.resumeFile?.id}').then(r => Object.values(r)[0])`);
  check('存成了这个岗位的定稿，和下载的是同一份', kept.finalResume?.fileId === kept.resumeFile?.id && hash(Buffer.from(file, 'base64')) === hash(one.bytes)); await page.shot('9-exported');
  await page.click('预览 PDF'); await until(() => page.ev("!!document.querySelector('.pdfv iframe')")); await sleep(1800); await page.shot('10-preview'); const seen = await page.ev("fetch(document.querySelector('.pdfv iframe').src.split('#')[0]).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest('SHA-256', b)).then(h => [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join(''))"); check('预览和导出逐字节相同', seen === hash(one.bytes));
  await page.click('返回修改'); await page.point(a); await page.caret(0); await page.type('最新的'); const two = await exported('导出 PDF'); check('改完立刻导出，是最新的', (await read(two.bytes)).includes('最新的'));
  await page.point(a); await page.caret(0); await page.type('🚀'); await page.click('导出 PDF'); check('印不出的字：说是哪个，不导出', !!await until(async () => (await page.text()).includes('「🚀」无法印在 PDF 上'))); await sleep(400); check('没有多下载一份', readdirSync(downloads).length === 0); await page.ev("scrollTo({ top: 0, behavior: 'instant' })"); await page.shot('11-missing'); await page.key('z', 4); await sleep(700);
  await page.ev("window.Worker = class { constructor() { setTimeout(() => this.onerror?.({ message: '' }), 50); } postMessage() {} terminate() {} }"); await page.go('blank'); await page.ev("window.Worker = class { constructor() { setTimeout(() => this.onerror?.({ message: '' }), 50); } postMessage() {} terminate() {} }"); await page.click('预览 PDF'); check('PDF 生成失败：能重试', !!await until(async () => (await page.text('.pdfv')).includes('PDF 生成失败'))); await page.shot('12-pdf-failed');

  // ---- 生成
  let mode = 'fail'; let calls = 0; let release = () => {}; await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.anthropic.com/*' }] });
  page.on('Fetch.requestPaused', async ({ requestId, request }) => { if (request.method !== 'OPTIONS') { calls++; if (mode === 'hold') await new Promise(done => { release = done; }); return page.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' }); } return page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'access-control-allow-origin', value: '*' }, { name: 'access-control-allow-headers', value: '*' }] }); });
  await chrome.tools.ev(`chrome.storage.local.get('packs').then(r => chrome.storage.local.set({ packs: r.packs.map(p => p.id === 'blank' ? ${JSON.stringify(job('blank'))} : p) }))`); await page.go('blank'); mode = 'hold';
  const spot = await page.ev("(() => { const r = [...document.querySelectorAll('button')].find(b => b.textContent === '生成修改建议').getBoundingClientRect(); return [r.x + 20, r.y + 10]; })()"); for (let n = 0; n < 3; n++) for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, ...spot);
  await until(() => calls > 0); await sleep(500); check('连点生成，只调用一次', calls === 1, `${calls} 次`); await page.shot('13-generating'); mode = 'fail'; release(); check('生成失败：说明原因', !!await until(async () => (await page.text()).includes('无法连接 Claude'), 60000)); await page.shot('14-failed');
  await page.go('none'); check('没有建议', (await page.text()).includes('暂无修改建议')); await page.shot('15-no-suggestions'); await page.go('old'); check('对不上的说几条', (await page.text()).includes('有 1 条建议与现在的资料不符')); await page.shot('16-hidden');
  await page.go('en'); await page.shot('17-en'); const en = await exported('导出 PDF'); writeFileSync(join(out, 'export.en.pdf'), en.bytes); check('英文：PDF 和纸面逐字一样', await read(en.bytes) === await paperText()); await sameLayout('英文', en.bytes);
  // 照原简历摆的标题行：职位在上、公司和地点在下，学校和地点一行、学位和时间一行
  await page.go('layout'); await page.shot('17b-layout'); const lay = await exported('导出 PDF'); writeFileSync(join(out, 'export.layout.pdf'), lay.bytes);
  check('照原简历摆：PDF 和纸面逐字一样', await read(lay.bytes) === await paperText()); await sameLayout('照原简历摆', lay.bytes); await sameHeads('照原简历摆', lay.bytes);
  await page.go('layoutzh'); await page.shot('17c-layout-zh'); const layZh = await exported('导出 PDF'); writeFileSync(join(out, 'export.layout-zh.pdf'), layZh.bytes);
  check('照原简历摆（中文）：PDF 和纸面逐字一样', await read(layZh.bytes) === await paperText()); await sameLayout('照原简历摆（中文）', layZh.bytes); await sameHeads('照原简历摆（中文）', layZh.bytes);
  // 任务单 22：没认成经历标题的行，原件上靠右的时间也放最右边；纸面和 PDF 的右端差不超过 0.5pt、基线差不超过 1pt
  { const pdf = await (await getDocument({ data: new Uint8Array(layZh.bytes), verbosity: 0 }).promise).getPage(1); const H = pdf.view[3];
    const hit = (await pdf.getTextContent()).items.filter(i => i.str.includes('2024.06')).map(i => ({ y: H - i.transform[5], end: i.transform[4] + i.width }))[0];
    const got = await page.ev("(() => { const a = document.querySelector('.a4').getBoundingClientRect(); const k = a.width / 595.28; const e = document.querySelector('.a4 .tx .tail'); if (!e) return null; const m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0'; e.prepend(m); const b = m.getBoundingClientRect(); m.remove(); const r = e.getBoundingClientRect(); const edge = document.querySelector('.a4 h4').getBoundingClientRect(); return { text: e.textContent, y: (b.bottom - a.top) / k, end: (r.right - a.left) / k, edge: (edge.right - a.left) / k, whole: e.closest('.tx').textContent }; })()");
    check('普通行靠右的那一截：纸面和 PDF 都贴着右边，位置一样', !!hit && !!got && got.text === '2023.03 – 2024.06' && got.whole === '校广播站编辑部 2023.03 – 2024.06' && Math.abs(got.end - got.edge) <= 0.5 && Math.abs(hit.end - got.end) <= 0.5 && Math.abs(hit.y - got.y) <= 1, hit && got ? `右端 PDF ${hit.end.toFixed(1)} 纸面 ${got.end.toFixed(1)}，基线 PDF ${hit.y.toFixed(1)} 纸面 ${got.y.toFixed(1)}` : '没找到');
    await page.ev("document.querySelector('.a4 .tx .tail').closest('.tx').focus()"); await page.caret(3); await page.type('新'); await sleep(300);
    check('改左边的字，右边那一截还在右边；改掉末尾就照平常排', await page.ev("document.querySelector('.a4 .tx .tail')?.textContent") === '2023.03 – 2024.06' && (await page.lines()).includes('校广播新站编辑部 2023.03 – 2024.06')); await page.key('z', 4); await sleep(300); }
  await page.go('en');
  // 英文项目的职位清空：鼠标移上去整段不跳、不出提示（PDF 里没有这一格），点进这一段才出「职位或专业」的提示。
  // 原简历名称和职位同一行，所以提示也在同一行，不多占一行
  await page.ev("(() => { const e = [...document.querySelectorAll('.a4 .r.en .role')].at(-1); e.focus(); getSelection().selectAllChildren(e); })()"); await page.key('Backspace'); await page.ev('document.activeElement.blur()'); await sleep(200);
  const row = "[...document.querySelectorAll('.a4 .r.en')].at(-1)"; const tall = () => page.ev(`${row}.getBoundingClientRect().height`); const bare = await tall(); const box = await page.ev(`(() => { const r = ${row}.getBoundingClientRect(); return [r.x + 40, r.y + r.height / 2]; })()`);
  await page.mouse('mouseMoved', box[0], box[1], 0); await sleep(150); const hovered = await tall(); const shown = () => page.ev(`${row}.querySelector('.role').getBoundingClientRect().width > 0`); const hoverShown = await shown();
  await page.ev(`${row}.querySelector('.org').focus()`); await sleep(100); const editing = await tall(); const editShown = await shown();
  check("英文职位空着：鼠标移上去不跳，点进这一段才提示", hovered === bare && !hoverShown && editShown && editing === bare, `${bare} → ${hovered} → ${editing}，提示 ${hoverShown} → ${editShown}`); await page.key('z', 4); await sleep(700);

  // ---- 只用键盘
  await page.go('old'); const reach = async (name) => { for (let n = 0; n < 160; n++) { if (await page.ev(`document.activeElement.textContent.trim() === ${JSON.stringify(name)} || document.activeElement.getAttribute('aria-label') === ${JSON.stringify(name)}`)) return true; await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); } return false; };
  const keys = []; for (const name of ['下一条建议', '采用', '预览 PDF']) { keys.push(await reach(name)); await page.key('Enter'); } await sleep(1200); keys.push(await reach('返回修改')); await page.key('Enter'); await sleep(300); keys.push(!(await page.ev("!!document.querySelector('dialog')")));
  await page.ev(`${page.line(b)}?.focus() ?? ${page.line(a)}.focus()`); await page.type('键盘改的'); keys.push((await page.lines()).some(l => l.includes('键盘改的'))); keys.push(await reach('导出 PDF')); await page.key('Enter'); keys.push(!!await until(() => readdirSync(downloads).some(f => f.endsWith('.pdf')), 8000)); check('只用键盘：切换、采用、预览、改字、导出', keys.every(Boolean), keys.join());
  await chrome.tools.ev(`chrome.storage.local.set({ profile: ${JSON.stringify(seed.zhOnly)} })`); await page.go('en2'); check('没填英文资料', (await page.text()).includes('请先填写英文资料')); await page.shot('18-no-profile');
  check('页面没有报错', chrome.problems.length === 0, chrome.problems.slice(0, 3).join(' | '));
} catch (error) { failed++; console.log(`中断：${error.stack}\n${chrome.problems.slice(0, 3).join("\n")}`); } finally { await chrome.close(); rmSync(work, { recursive: true, force: true }); }
console.log(failed ? `${failed} 项不过` : '全部通过'); process.exitCode = failed ? 1 : 0;
