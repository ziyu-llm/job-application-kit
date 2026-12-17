// @vitest-environment node
// 简历排成 PDF（v0.3 任务单 17）：用真编译器、真字体排，再用插件里读简历的 pdf.js 读回来。真插件里的检查见 npm run try-pdf。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { patchedCompiler, WASM_PATH } from '../../scripts/typst/compiler.mjs';
import { composeResume, type ComposedResume, type Lang } from '../../src/contracts';
import { createResumePrinter } from '../../src/resume-pdf';
import { missingGlyphs, typstDoc, type TypstDoc } from '../../src/resume-pdf/doc';
import { createTypesetter, type CompilerModule } from '../../src/resume-pdf/typeset';
import { personas } from '../fixtures/load';

const OUT = resolve('private/shot/17'); mkdirSync(OUT, { recursive: true });
const PAGE = { width: 595.28, height: 841.89, x: 51, y: 48 };
let typeset: (doc: TypstDoc) => Uint8Array;
beforeAll(async () => {
  const shell = join(OUT, 'compiler.mjs'); writeFileSync(shell, patchedCompiler());
  typeset = await createTypesetter(await import(/* @vite-ignore */ pathToFileURL(shell).href) as CompilerModule, readFileSync(WASM_PATH), async (file) => new Uint8Array(readFileSync(resolve('assets/typst/fonts', file))));
}, 60_000);

interface Piece { str: string; x: number; y: number; width: number; size: number; page: number }
async function read(pdf: Uint8Array) {
  const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
  const items: Piece[] = []; const links: string[] = []; let text = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    for (const a of await page.getAnnotations()) if (a.url) links.push(a.url);
    for (const item of (await page.getTextContent()).items) {
      if (!('str' in item)) continue;
      text += item.str + (item.hasEOL ? '\n' : '');
      if (item.str.trim()) items.push({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width, size: Math.abs(item.transform[3]) || 10.5, page: n });
    }
    text += '\n';
  }
  return { pages: doc.numPages, items, links, text };
}
/** 简历上该印出来的字，按顺序。空白不比：PDF 里没有换行和空格的位置之分 */
const wanted = (r: ComposedResume) => [r.name, r.contact.join('|'), ...r.sections.flatMap((s) => [s.title, ...s.items.map((i) => (i.kind === 'entry' ? i.org + i.role + i.date : `${i.kind === 'bullet' ? '•' : ''}${i.text}`))])].join('');
/** 竖线是联系方式之间的分隔，换行的地方不印 */
const squash = (text: string) => text.replace(/[\s|]+/g, '');
/** 不出界、不重叠 */
function checkLayout(items: Piece[]) {
  for (const i of items) {
    expect(i.x, i.str).toBeGreaterThanOrEqual(PAGE.x - 1); // 行尾的全角标点右半边是空的，英文逗号、连字符会稍微突出一点，都是正常排法
    const hang = /[，。、；：！？）》”」]$/u.test(i.str) ? i.size / 2 : /[,.\-–]$/.test(i.str) ? 4 : 1;
    expect(i.x + i.width, i.str).toBeLessThanOrEqual(PAGE.width - PAGE.x + hang);
    expect(i.y, i.str).toBeGreaterThanOrEqual(PAGE.y - 3); expect(i.y, i.str).toBeLessThanOrEqual(PAGE.height - PAGE.y);
  }
  for (const [n, a] of items.entries()) for (const b of items.slice(n + 1)) {
    if (a.page !== b.page) continue;
    const over = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x); const apart = Math.abs(a.y - b.y);
    // 相邻全角标点会挤掉空着的那半边
    const squeezed = apart < 1 && /[（）《》“”「」，。、；：]/u.test(a.str.slice(-1) + b.str[0]) ? a.size * 0.55 : 1;
    if (over > squeezed && apart < Math.min(a.size, b.size) * 0.7) throw new Error(`「${a.str}」和「${b.str}」叠在一起`);
  }
}
const resume = (lang: Lang, change: Partial<ComposedResume> = {}): ComposedResume => ({ lang, name: lang === 'zh' ? '林晓' : 'Xiao Lin', contact: [], sections: [], ...change });
const lines = (lang: Lang, ...text: string[]) => resume(lang, { sections: [{ section: 'skill', title: lang === 'zh' ? '专业技能' : 'SKILLS', items: text.map((one) => ({ kind: 'text', text: one, fieldIds: [] })) }] });

describe('读回来逐字一样', () => {
  for (const [name, person] of Object.entries(personas)) for (const lang of ['zh', 'en'] as const) it(`${name} ${lang}`, async () => {
    const r = composeResume(person, lang); expect(missingGlyphs(r)).toEqual([]);
    const pdf = typeset(typstDoc(r)); writeFileSync(join(OUT, `${name}.${lang}.pdf`), pdf);
    const got = await read(pdf);
    expect(squash(got.text)).toBe(squash(wanted(r))); checkLayout(got.items);
    // 英文的词之间有空格，换行处不加连字符
    if (lang === 'en') for (const s of r.sections) for (const i of s.items) if (i.kind === 'bullet') expect(got.text.replace(/\s+/g, ' ')).toContain(i.text);
  });

  it('邮箱、网址点得开', async () => {
    const got = await read(typeset(typstDoc(resume('zh', { contact: ['电话：136-0000-8192', '邮箱：a.b@example.com', '苏州', 'github.com/ruolan-example'], sections: [{ section: 'project', title: '项目经历', items: [{ kind: 'text', text: 'https://p.example.com/x?a=1', fieldIds: [] }, { kind: 'text', text: 'Node.js、Vue.js', fieldIds: [] }, { kind: 'text', text: 'Node.js', fieldIds: [] }] }] }))));
    expect([...new Set(got.links)]).toEqual(['mailto:a.b@example.com', 'https://github.com/ruolan-example', 'https://p.example.com/x?a=1']);
  });

  it('字库里每个中文字都读得回来', async () => {
    const ranges = JSON.parse(readFileSync('src/resume-pdf/glyphs.json', 'utf8')) as number[]; const chars: string[] = [];
    for (let i = 0; i < ranges.length; i += 2) for (let n = 0; n < ranges[i + 1]!; n++) chars.push(String.fromCodePoint(ranges[i]! + n));
    const han = chars.filter((c) => /[\p{sc=Han}，。：；、（）《》“”]/u.test(c) && c.normalize('NFKC') === c);
    expect(han.length).toBeGreaterThan(20_000);
    const rows = han.join('').match(/.{1,40}/gu)!;
    for (const bold of [false, true]) {
      const got = await read(typeset(typstDoc(bold ? resume('zh', { sections: [{ section: 'project', title: '项目经历', items: rows.map((org) => ({ kind: 'entry', org, role: '', date: '', fieldIds: [] })) }] }) : lines('zh', ...rows))));
      const back = new Set(got.text); expect(han.filter((c) => !back.has(c))).toEqual([]);
    }
  }, 120_000);
});

describe('写什么印什么', () => {
  it.each(['zh', 'en'] as const)('%s：排版符号原样印出，不当代码执行', async (lang) => {
    const odd = ['#let x = 1 #x #sys.version', '$E = mc^2$ C# C++ R&D', '*粗* _斜_ `码` ~ @ref <a> = - + /', 'C:\\temp\\n \\u{41} "双" \'单\' “弯” ‘弯’', '[x] {y} //注释 /* 注释 */ --- -- ...', '#include "x.typ" #panic("boom")', 'https://a.example.com//b#c'];
    const r = { ...lines(lang, ...odd), name: '#strong[x] $y$ "z"', contact: ['*a*@example.com', '#b'] };
    expect(missingGlyphs(r)).toEqual([]);
    expect(squash((await read(typeset(typstDoc(r)))).text)).toBe(squash(wanted(r)));
  });
  it('看不见的字符去掉，不算印不出', async () => {
    const r = lines('zh', 'a\u200Bb\uFEFFc\u00ADd\te'); expect(missingGlyphs(r)).toEqual([]);
    expect(squash((await read(typeset(typstDoc(r)))).text)).toContain('abcde');
  });
});

describe('很长、很短的内容', () => {
  const url = `https://example.com/${'very-long-path-segment/'.repeat(12)}end`; const word = 'Supercalifragilistic'.repeat(8);
  it.each(['zh', 'en'] as const)('%s：超长网址、公司名、职位、姓名、联系方式，不重叠不出界', async (lang) => {
    const org = lang === 'zh' ? '星澜未来人工智能科技（上海）有限公司北京第二分公司大模型事业部基础架构与推理平台研发中心' : 'Starwave Future Artificial Intelligence Technology (Shanghai) Co., Ltd., Beijing Second Branch, Foundation Models Division';
    const date = lang === 'zh' ? '2026.06 – 2026.09' : 'Jun 2026 – Sep 2026';
    const r = resume(lang, { name: (lang === 'zh' ? '欧阳' : 'Alexandria ').repeat(12).trim(), contact: ['136-0000-8192', `${'a'.repeat(60)}@example.com`, url, 'github.com/x'], sections: [{ section: 'experience', title: lang === 'zh' ? '实习经历' : 'EXPERIENCE', items: [
      { kind: 'entry', org, role: org, date, fieldIds: [] }, { kind: 'bullet', text: `${url} ${word}`, fieldIds: [] }, { kind: 'text', text: url, fieldIds: [] }, { kind: 'entry', org: word, role: word, date, fieldIds: [] }, { kind: 'entry', org: '', role: org, date: '', fieldIds: [] }] }] });
    const pdf = typeset(typstDoc(r)); writeFileSync(join(OUT, `long.${lang}.pdf`), pdf); const got = await read(pdf);
    checkLayout(got.items); expect(got.links).toContain(url);
    for (const part of [url, word, org]) expect(squash(got.text)).toContain(squash(part).slice(0, 30));
    expect([...squash(got.text)].sort().join('')).toBe([...squash(wanted(r))].sort().join(''));
  });
  it('两页以上：接着排，一个字不少', async () => {
    const r = composeResume(personas.pivot, 'zh'); const long = { ...r, sections: Array.from({ length: 6 }, () => r.sections).flat() };
    const pdf = typeset(typstDoc(long)); writeFileSync(join(OUT, 'pages.zh.pdf'), pdf); const got = await read(pdf);
    expect(got.pages).toBeGreaterThan(2); expect(squash(got.text)).toBe(squash(wanted(long))); checkLayout(got.items);
  });
  it('只有姓名、什么都没有', async () => {
    const got = await read(typeset(typstDoc(resume('zh')))); expect([got.pages, squash(got.text)]).toEqual([1, '林晓']);
    expect((await read(typeset(typstDoc(resume('en', { name: '' }))))).pages).toBe(1);
  });
});

it('印不出的字：指出是哪个，每个一次；印得出的不误报', () => {
  expect(missingGlyphs({ ...lines('zh', '做了🚀一个👩‍💻工具🚀，𠮷野家', 'a ❤️ b 한국'), name: '王㵘' })).toEqual(['㵘', '🚀', '👩‍💻', '𠮷', '❤️', '한', '국']);
  expect(missingGlyphs(lines('zh', '喆堃祎珺淼犇 éüñ × ≥ → • – — … ℃ ① Ⅳ 「」'))).toEqual([]);
});

describe('升级编译器时', () => {
  it('写法对不上就报错', () => {
    expect(() => patchedCompiler('const a = 1;')).toThrow('找不到要替换的代码');
    const source = readFileSync(WASM_PATH.replace(/_bg\.wasm$/, '.mjs'), 'utf8');
    expect(() => patchedCompiler(`${source}\nnew Function(x)`)).toThrow('插件不允许的写法');
    expect(patchedCompiler(source)).not.toMatch(/new Function|\beval\(/);
  });
});

describe('连着改', () => {
  class FakeWorker { onmessage: ((e: { data: unknown }) => void) | null = null; onerror: ((e: { message: string }) => void) | null = null; sent: { id: number; doc: TypstDoc }[] = []; terminate = vi.fn(); postMessage(m: { id: number; doc: TypstDoc }) { this.sent.push(m); } done() { const m = this.sent.at(-1)!; this.onmessage!({ data: { id: m.id, pdf: new TextEncoder().encode(m.doc.name) } }); } }
  const named = (n: number) => resume('en', { name: `v${n}` }); const text = (r: { pdf?: Uint8Array }) => new TextDecoder().decode(r.pdf);
  it('20 次：中间的跳过，全都拿到最后一次的内容；用到才开后台', async () => {
    const worker = new FakeWorker(); const start = vi.fn(() => worker as unknown as Worker); const printer = createResumePrinter(start);
    expect(start).not.toHaveBeenCalled();
    const all = Array.from({ length: 20 }, (_, n) => printer.print(named(n + 1)));
    expect(worker.sent).toHaveLength(1); worker.done(); expect(worker.sent).toHaveLength(2); worker.done();
    expect((await Promise.all(all)).map(text)).toEqual(Array(20).fill('v20')); expect(start).toHaveBeenCalledTimes(1);
  });
  it('排了 200 次：换一个新的后台，把内存还回去', async () => {
    const workers: FakeWorker[] = []; const printer = createResumePrinter(() => { workers.push(new FakeWorker()); return workers.at(-1) as unknown as Worker; });
    for (let n = 1; n <= 201; n++) { const one = printer.print(named(n)); workers.at(-1)!.done(); expect(text(await one)).toBe(`v${n}`); }
    expect(workers.map((w) => w.sent.length)).toEqual([200, 1]); expect(workers[0]!.terminate).toHaveBeenCalled();
  });
  it('出错：这一次报错，下一次重新开后台；有印不出的字就不排', async () => {
    const workers = [new FakeWorker(), new FakeWorker()]; let n = 0; const printer = createResumePrinter(() => workers[n++] as unknown as Worker);
    const first = printer.print(named(1)); workers[0]!.onmessage!({ data: { id: 1, error: '坏了' } }); await expect(first).rejects.toThrow('坏了'); expect(workers[0]!.terminate).toHaveBeenCalled();
    const second = printer.print(named(2)); workers[1]!.done(); expect(text(await second)).toBe('v2');
    expect(await printer.print(resume('zh', { name: '🚀' }))).toEqual({ missing: ['🚀'] }); expect(workers[1]!.sent).toHaveLength(1);
    const third = printer.print(named(3)); printer.close(); await expect(third).rejects.toThrow('已关闭');
  });
});
