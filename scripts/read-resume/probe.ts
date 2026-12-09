// 读简历探针：用插件自己的读取代码读一份简历，再把 PDF 每一块字的位置打出来。
// 不要直接跑这个文件，用 `npm run read-resume -- <文件>`（见 scripts/read-resume.mjs）。
// 不调用模型，不花钱。结果写进 private/read-resume/（不提交）。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { getDocument } from 'pdfjs-dist';
import { expect, it, vi } from 'vitest';
import { createEngine } from '../../src/engine';

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href,
}));

const file = process.env.RESUME_FILE ?? '';
const outDir = resolve(process.env.OUT_DIR ?? 'private/read-resume');

/** PDF 每一块字：页码、x、y、宽、高、字体、是否行尾、文字。y 从纸的底部往上量。 */
async function positions(bytes: Uint8Array): Promise<string> {
  const rows = ['page\tx\ty\twidth\theight\tfont\teol\ttext'];
  const task = getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const [, , , , x, y] = item.transform as number[];
        const r = (v: number | undefined) => (v ?? 0).toFixed(1);
        rows.push([n, r(x), r(y), r(item.width), r(item.height), item.fontName, item.hasEOL ? 1 : 0, JSON.stringify(item.str)].join('\t'));
      }
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return rows.join('\n') + '\n';
}

it('读简历', async () => {
  expect(file, '缺 RESUME_FILE').not.toBe('');
  const bytes = await readFile(file);
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const fileName = basename(file);
  const lang = /[一-鿿]/u.test(fileName) || fileName.includes('.zh.') ? 'zh' : 'en';
  const result = await createEngine({ apiKey: '' }).extractResumeText({ data, fileName, lang });

  await mkdir(outDir, { recursive: true });
  const textPath = resolve(outDir, `${fileName}.txt`);
  await writeFile(textPath, result.text);
  const written = [textPath];
  if (result.origin === 'pdf') {
    const posPath = resolve(outDir, `${fileName}.positions.tsv`);
    await writeFile(posPath, await positions(new Uint8Array(bytes)));
    written.push(posPath);
  }

  const lines = result.text.split('\n');
  console.log([
    `文件：${file}`,
    `格式：${result.origin}，语言：${lang}，${lines.length} 行`,
    result.warnings.length ? `提示：${result.warnings.join('；')}` : '',
    `写到：\n  ${written.join('\n  ')}`,
    '----- 插件读到的文字（行号: 内容）-----',
    ...lines.map((l, i) => `${String(i + 1).padStart(3)}: ${l}`),
  ].filter(Boolean).join('\n'));
});
