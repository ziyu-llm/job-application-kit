#!/usr/bin/env node
// 在真插件里断网把简历排成 PDF：读回来对不对、多快、没用到时加没加载、连着改 20 次拿到的是不是最后一次，再量安装包多大。
//
//   npm run try-pdf -- [--no-build]
//
// 只用虚构人物，PDF 放在 private/shot/17/。在 Claude Code 里跑要关掉沙箱。
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'); const out = join(root, 'private/shot/17'); mkdirSync(out, { recursive: true });
const run = (args) => { const done = spawnSync('npx', args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }); if (done.status) process.exit(1); };
if (!process.argv.includes('--no-build')) run(['wxt', 'build']);
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '过    ' : '不过  '}${name}${detail === '' ? '' : `  → ${detail}`}`); };

// 界面还没接上（任务单 18），所以把排版的入口和虚构人物单独打成一段，放进真的主页面里跑
const entry = join(out, 'entry.ts');
writeFileSync(entry, `import { createResumePrinter } from '${root}/src/resume-pdf';
import { composeResume, composedText } from '${root}/src/contracts';
import { algo } from '${root}/tests/fixtures/personas/algo'; import { data } from '${root}/tests/fixtures/personas/data';
import { eng } from '${root}/tests/fixtures/personas/eng'; import { pivot } from '${root}/tests/fixtures/personas/pivot';
Object.assign(window, { pdfTry: { createResumePrinter, composeResume, composedText, people: { algo, data, eng, pivot } } });`);
const bundle = await build({ root, configFile: false, logLevel: 'error', build: { write: false, lib: { entry, formats: ['iife'], name: 'pdfTry' } } });
const code = [bundle].flat()[0].output[0].code; rmSync(entry);

const read = async (data) => {
  const doc = await getDocument({ data, verbosity: 0 }).promise; let text = '';
  for (let n = 1; n <= doc.numPages; n++) for (const item of (await (await doc.getPage(n)).getTextContent()).items) text += item.str ?? '';
  return text.replace(/[\s|•]+/g, '');
};

const chrome = await launch(join(root, '.output/chrome-mv3'), {}, { hosts: 'MAP * ~NOTFOUND' });
try {
  const page = await chrome.open(`chrome-extension://${chrome.id}/manager.html`);
  const ev = page.ev;
  const loaded = () => ev("performance.getEntriesByType('resource').map(e => e.name).filter(n => /typst|resume-pdf/.test(n)).length");
  check('打开主页面时不加载编译器和字体', await loaded() === 0);
  await ev(code); await ev(`window.b64 = pdf => { let s = ''; for (const b of pdf) s += String.fromCharCode(b); return btoa(s); }; window.printer = pdfTry.createResumePrinter();`);
  check('断网', await ev("fetch('https://example.com').then(() => false, () => true)"));
  const times = [];
  for (const who of ['pivot', 'algo', 'data', 'eng']) for (const lang of ['zh', 'en']) {
    const got = await ev(`(async () => { const r = pdfTry.composeResume(pdfTry.people.${who}, '${lang}'); const t = performance.now(); const { pdf } = await printer.print(r); return { ms: Math.round(performance.now() - t), pdf: b64(pdf), want: pdfTry.composedText(r), raws: r.sections.flatMap(s => s.items).filter(i => i.raw).map(i => [i.raw, i.text]) }; })()`);
    const pdf = Buffer.from(got.pdf, 'base64'); writeFileSync(join(out, `ext.${who}.${lang}.pdf`), pdf); times.push(got.ms);
    let want = got.want; for (const [raw, text] of got.raws) want = want.replace(raw, () => text);
    check(`${who} ${lang}：读回来逐字一样`, await read(new Uint8Array(pdf)) === want.replace(/[\s|•]+/g, ''), `${got.ms} 毫秒，${Math.round(pdf.length / 1024)} KB`);
  }
  check('第一次不超过 3 秒', times[0] <= 3000, `${times[0]} 毫秒`); check('之后每次不超过 1 秒', Math.max(...times.slice(1)) <= 1000, `最慢 ${Math.max(...times.slice(1))} 毫秒`);
  const many = await ev(`(async () => { const r = pdfTry.composeResume(pdfTry.people.pivot, 'zh'); let gap = 0, last = performance.now(); const timer = setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; }, 5);
    const t = performance.now(); const all = []; for (let n = 1; n <= 20; n++) { all.push(printer.print({ ...r, name: '第' + n + '版' })); await new Promise(ok => setTimeout(ok, 15)); }
    const done = await Promise.all(all); clearInterval(timer); return { ms: Math.round(performance.now() - t), gap: Math.round(gap), last: b64(done.at(-1).pdf), first: b64(done[0].pdf) }; })()`);
  check('连着改 20 次，最后拿到第 20 版', (await read(new Uint8Array(Buffer.from(many.last, 'base64')))).startsWith('第20版'), `共 ${many.ms} 毫秒`);
  check('排版时页面不卡', many.gap < 100, `最长停顿 ${many.gap} 毫秒`);
  check('印不出的字指出来', JSON.stringify(await ev("printer.print({ ...pdfTry.composeResume(pdfTry.people.pivot, 'zh'), name: '𠮷🚀' })")) === '{"missing":["𠮷","🚀"]}');
  const again = await ev(`(async () => { printer.close(); window.printer = pdfTry.createResumePrinter(); const t = performance.now(); await printer.print(pdfTry.composeResume(pdfTry.people.pivot, 'zh')); return Math.round(performance.now() - t); })()`);
  check('关掉再开也能排', again <= 3000, `${again} 毫秒`);
} finally { await chrome.close(); }

const zip = join(out, 'size.zip'); rmSync(zip, { force: true });
spawnSync('zip', ['-qr9', zip, '.'], { cwd: join(root, '.output/chrome-mv3') }); const size = statSync(zip).size / 1e6; rmSync(zip);
check('安装包不超过 27 MB', size <= 27, `${size.toFixed(1)} MB`);
check('许可证在安装包里', readdirSync(join(root, '.output/chrome-mv3/typst/licenses')).length === 4);
console.log(failed ? `\n${failed} 项不过` : '\n全部通过'); process.exit(failed ? 1 : 0);
