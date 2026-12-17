import mammoth from 'mammoth/mammoth.browser.js';
import { getDocument, GlobalWorkerOptions, PDFWorker } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { EngineApi, ResumeDoc } from '../contracts';
import { foldCjkRadicals } from '../honesty';
import { docxHtmlToText } from './docx-text';
import { reflowPdfPage } from './pdf-reflow';

// Vite emits this worker as an extension asset; no CDN or remote script is used.
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const PDF_WARNING = 'PDF 的文字顺序可能乱，请逐项核对';
/** 有的 PDF 字体没带「这个字形是哪个字」的对照，数字读出来是空的（日期剩下「. - .」）。读不出来就不猜，提醒换一份 */
export const NO_DIGITS_WARNING = '这份 PDF 里的数字读不出来（日期、电话、成绩都会是空的），建议上传 Word 或直接粘贴文字';
/** 读 PDF 后给用户的提示 */
export const pdfWarnings = (text: string): string[] => [PDF_WARNING, ...(/[0-9０-９]/u.test(text) ? [] : [NO_DIGITS_WARNING])];
const SCANNED_ERROR = '这个文件里几乎没有文字，可能是扫描件，请上传 Word 或直接粘贴文字';
const DOCX_STYLE_NOTICE = /^(?:Unrecognised (?:paragraph|run) style:|An unrecognised element was ignored:)/iu;

async function extractPdf(data: ArrayBuffer): Promise<string> {
  // PDF.js treats non-HTTP extension origins as cross-origin and would create
  // a blob wrapper. An explicit local module worker avoids that MV3 CSP issue.
  const port = typeof Worker === 'undefined' ? undefined : new Worker(pdfWorkerUrl, { type: 'module' });
  const worker = port ? PDFWorker.create({ port }) : undefined;
  // PDF.js may transfer/detach its input buffer. Keep the caller's data intact.
  const task = getDocument({ data: new Uint8Array(data.slice(0)), worker });
  try {
    const document = await task.promise;
    const pages: string[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      try {
        const content = await page.getTextContent();
        const [left, , right] = page.view;
        pages.push(reflowPdfPage(content.items, { left: left!, right: right! }));
      } finally {
        page.cleanup();
      }
    }
    return pages.join('\n\n');
  } finally {
    try {
      await task.destroy();
    } finally {
      worker?.destroy();
      port?.terminate();
    }
  }
}

export const extractResumeText: EngineApi['extractResumeText'] = async ({ data, fileName, lang }) => {
  const extension = fileName.split('.').pop()?.toLowerCase();
  if (extension !== 'docx' && extension !== 'pdf') {
    throw new Error('只支持 Word（.docx）或 PDF 文件，也可以直接粘贴简历文字');
  }

  let text: string;
  const warnings: string[] = [];
  try {
    if (extension === 'docx') {
      const result = await mammoth.convertToHtml({ arrayBuffer: data }, {
        includeEmbeddedStyleMap: false,
        convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
      });
      text = docxHtmlToText(result.value);
      warnings.push(...result.messages
        .filter(({ type, message }) => type !== 'warning' || !DOCX_STYLE_NOTICE.test(message))
        .map(({ message }) => message));
    } else {
      text = (await extractPdf(data)).trim();
      warnings.push(...pdfWarnings(text));
    }
  } catch {
    throw new Error('无法读取这个文件，请检查文件是否损坏或加密；也可以上传 Word 或直接粘贴文字');
  }

  // Store the same ordinary Chinese characters that honesty uses for comparison.
  text = foldCjkRadicals(text);
  if (Array.from(text.replace(/\s/gu, '')).length < 50) throw new Error(SCANNED_ERROR);

  return {
    lang,
    text,
    origin: extension,
    fileName,
    warnings,
    importedAt: new Date().toISOString(),
  } satisfies ResumeDoc;
};
