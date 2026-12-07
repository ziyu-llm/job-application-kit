import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { algo } from '../../tests/fixtures/personas/algo';
import { createEngine } from './index';

const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  bindPort: vi.fn(),
  destroyWorker: vi.fn(),
}));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: mocks.getDocument,
  PDFWorker: class {
    static create(options: unknown) { return new this(options); }
    constructor(options: unknown) { mocks.bindPort(options); }
    destroy() { mocks.destroyWorker(); }
  },
}));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/assets/pdf.worker.test.mjs' }));

const terminate = vi.fn();
const startWorker = vi.fn();
const engine = createEngine({ apiKey: '' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('Worker', class {
    constructor(url: string, options: unknown) { startWorker(url, options); }
    terminate = terminate;
  });
});
afterEach(() => vi.unstubAllGlobals());

it('浏览器直接创建打包后的 module worker 并交给 PDF.js，不经过 blob wrapper', async () => {
  const cleanup = vi.fn();
  const destroy = vi.fn();
  mocks.getDocument.mockReturnValue({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        view: [0, 0, 612, 792],
        getTextContent: async () => ({
          items: [{ str: algo.resumes.zh!.text, transform: [11, 0, 0, 11, 36, 744], width: 400, height: 11, hasEOL: true }],
        }),
        cleanup,
      }),
    }),
    destroy,
  });
  await engine.extractResumeText({ data: new ArrayBuffer(1), fileName: 'resume.pdf', lang: 'zh' });
  expect(startWorker).toHaveBeenCalledWith('/assets/pdf.worker.test.mjs', { type: 'module' });
  expect(mocks.bindPort).toHaveBeenCalledWith({ port: expect.any(Worker) });
  expect(mocks.getDocument.mock.calls[0]![0].worker).toBeDefined();
  expect(cleanup).toHaveBeenCalledOnce();
  expect(destroy).toHaveBeenCalledOnce();
  expect(mocks.destroyWorker).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});

it('PDF 加载失败也释放本地 worker', async () => {
  const destroy = vi.fn();
  mocks.getDocument.mockReturnValue({ promise: Promise.reject(new Error('invalid PDF')), destroy });
  await expect(engine.extractResumeText({
    data: new ArrayBuffer(1), fileName: 'broken.pdf', lang: 'zh',
  })).rejects.toThrow('无法读取这个文件');
  expect(destroy).toHaveBeenCalledOnce();
  expect(mocks.destroyWorker).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});
