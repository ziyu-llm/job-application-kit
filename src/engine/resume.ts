import mammoth from 'mammoth/mammoth.browser.js';
import { getDocument, GlobalWorkerOptions, PDFWorker } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { EngineApi, LineMark, ResumeDoc } from '../contracts';
import { foldCjkRadicals } from '../honesty';
import { docxHtmlToLines } from './docx-text';
import { boldOfItems, drawnChars } from './pdf-bold';
import type { PageImage } from './model';
import { reflowPdfPageMarked, type MarkedLine } from './pdf-reflow';
import { TIDY_MAX_PAGES } from './tidy';

// Vite emits this worker as an extension asset; no CDN or remote script is used.
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const PDF_WARNING = 'PDF 的文字顺序可能乱，请逐项核对';
/** 有的 PDF 字体没带「这个字形是哪个字」的对照，数字读出来是空的（日期剩下「. - .」）。读不出来就不猜，提醒换一份 */
export const NO_DIGITS_WARNING = '这份 PDF 里的数字读不出来（日期、电话、成绩都会是空的），建议上传 Word 或直接粘贴文字';
/** 读 PDF 后给用户的提示 */
export const pdfWarnings = (text: string): string[] => [PDF_WARNING, ...(/[0-9０-９]/u.test(text) ? [] : [NO_DIGITS_WARNING])];
const SCANNED_ERROR = '这个文件里几乎没有文字，可能是扫描件，请上传 Word 或直接粘贴文字';
const DOCX_STYLE_NOTICE = /^(?:Unrecognised (?:paragraph|run) style:|An unrecognised element was ignored:)/iu;

/** 开一份 PDF，用完关掉（连同 worker） */
async function withPdf<T>(data: ArrayBuffer, use: (document: Awaited<ReturnType<typeof getDocument>['promise']>) => Promise<T>): Promise<T> {
  // PDF.js treats non-HTTP extension origins as cross-origin and would create
  // a blob wrapper. An explicit local module worker avoids that MV3 CSP issue.
  const port = typeof Worker === 'undefined' ? undefined : new Worker(pdfWorkerUrl, { type: 'module' });
  const worker = port ? PDFWorker.create({ port }) : undefined;
  // PDF.js may transfer/detach its input buffer. Keep the caller's data intact.
  // fontExtraProperties：要字体的名字，认粗体（任务单 21）
  const task = getDocument({ data: new Uint8Array(data.slice(0)), worker, fontExtraProperties: true });
  try {
    return await use(await task.promise);
  } finally {
    try {
      await task.destroy();
    } finally {
      worker?.destroy();
      port?.terminate();
    }
  }
}

function extractPdf(data: ArrayBuffer): Promise<MarkedLine[]> {
  return withPdf(data, async (document) => {
    const lines: MarkedLine[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      try {
        const content = await page.getTextContent();
        const [left, , right] = page.view;
        // 认加粗要画法和字体名，读不出来（个别 PDF 字体坏了）就当没有加粗，字照样读
        let bold: (boolean[] | undefined)[] = [];
        try {
          const ops = await page.getOperatorList();
          const name = (ref: string): string | undefined => { try { return (page.commonObjs.get(ref) as { name?: string } | undefined)?.name; } catch { return undefined; } };
          bold = boldOfItems(content.items as { str?: string }[], drawnChars(ops, name));
        } catch { bold = []; }
        if (number > 1) lines.push({ text: '', bold: [] });
        lines.push(...reflowPdfPageMarked(content.items.map((item, i) => (bold[i] ? { ...item, bold: bold[i] } : item)), { left: left!, right: right! }));
      } finally {
        page.cleanup();
      }
    }
    return lines;
  });
}

/** 一页图片长边多少像素：够模型看清哪些字在一行、哪些靠右，再大只是多花钱 */
const PAGE_LONG_EDGE = 1568;
/**
 * 把 PDF 每一页画成图片，给模型对照页面整理用（任务单 22）。只在浏览器里能用（要 canvas）。
 * 页数超过 TIDY_MAX_PAGES 的不画，返回空。
 */
export function renderPdfPages(data: ArrayBuffer): Promise<PageImage[]> {
  return withPdf(data, async (document) => {
    if (document.numPages > TIDY_MAX_PAGES) return [];
    const pages: PageImage[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      try {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: PAGE_LONG_EDGE / Math.max(base.width, base.height) });
        const canvas = globalThis.document.createElement('canvas');
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        await page.render({ canvas, viewport, background: '#fff' }).promise;
        pages.push({ mediaType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1]! });
      } finally {
        page.cleanup();
      }
    }
    return pages;
  });
}

export const extractResumeText: EngineApi['extractResumeText'] = async ({ data, fileName, lang }) => {
  const extension = fileName.split('.').pop()?.toLowerCase();
  if (extension !== 'docx' && extension !== 'pdf') {
    throw new Error('只支持 Word（.docx）或 PDF 文件，也可以直接粘贴简历文字');
  }

  let text: string; let marked: MarkedLine[];
  const warnings: string[] = [];
  try {
    if (extension === 'docx') {
      const result = await mammoth.convertToHtml({ arrayBuffer: data }, {
        includeEmbeddedStyleMap: false,
        convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
      });
      marked = docxHtmlToLines(result.value); text = marked.map((l) => l.text).join('\n');
      warnings.push(...result.messages
        .filter(({ type, message }) => type !== 'warning' || !DOCX_STYLE_NOTICE.test(message))
        .map(({ message }) => message));
    } else {
      marked = await extractPdf(data); text = marked.map((l) => l.text).join('\n').trim();
      warnings.push(...pdfWarnings(text));
    }
  } catch {
    throw new Error('无法读取这个文件，请检查文件是否损坏或加密；也可以上传 Word 或直接粘贴文字');
  }

  // Store the same ordinary Chinese characters that honesty uses for comparison.
  text = foldCjkRadicals(text);
  if (Array.from(text.replace(/\s/gu, '')).length < 50) throw new Error(SCANNED_ERROR);

  // 每个非空行在原件上怎么摆（任务单 21），字和 text 一样换成普通汉字
  const fold = (x: string) => foldCjkRadicals(x).trim();
  const marks: LineMark[] = marked.filter((l) => l.text.trim()).map((l) => ({ ...(l.right ? { right: fold(l.right) } : {}), ...(l.bold.length ? { bold: l.bold.map(fold) } : {}) }));
  return {
    lang,
    text,
    marks,
    origin: extension,
    fileName,
    warnings,
    importedAt: new Date().toISOString(),
  } satisfies ResumeDoc;
};
