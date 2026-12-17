// 简历排成 PDF（v0.3 任务单 17，ADR 0011）。只在主页面的「改简历」里用，不联网。
import type { ComposedResume } from '../contracts';
import { missingGlyphs, typstDoc } from './doc';

/** missing：字库里没有的字，有的话不排，免得印出空框 */
export type ResumePdf = { pdf: Uint8Array<ArrayBuffer>; missing?: undefined } | { pdf?: undefined; missing: string[] };
/** 编译器不会清缓存，实测每排一次多占约 1 MB（reset() 也不清）。排满这么多次就关掉后台，下次开新的，约 0.1 秒 */
const RENEW_AFTER = 200;
interface Waiting { resume: ComposedResume; resolve: (pdf: ResumePdf) => void; reject: (error: Error) => void }

/**
 * 一个页面开一个。连着调用时只排最新的内容：正在排的排完，中间的跳过，它们也拿到最新那份。
 * 第一次调用才开后台线程、读编译器和字体，之后一直留着；close() 释放。
 */
export function createResumePrinter(start: () => Worker = () => new Worker('/resume-pdf-worker.js', { type: 'module' })) {
  let worker: Worker | undefined; let running: Waiting[] | undefined; let waiting: Waiting[] = []; let id = 0; let used = 0;

  function stop(error: Error) {
    worker?.terminate(); worker = undefined;
    const all = [...(running ?? []), ...waiting]; running = undefined; waiting = [];
    for (const one of all) one.reject(error);
  }
  function next() {
    if (running || !waiting.length) return;
    running = waiting; waiting = []; id++;
    if (!worker) {
      worker = start(); used = 0;
      worker.onerror = (event) => stop(new Error(`简历排版失败：${event.message || '后台线程出错'}`));
      worker.onmessage = ({ data }: MessageEvent<{ id: number; pdf?: Uint8Array<ArrayBuffer>; error?: string }>) => {
        if (data.id !== id || !running) return;
        // 出错后编译器的状态不可靠，下次重新开一个
        if (!data.pdf) { const left = waiting; waiting = []; stop(new Error(data.error ?? '简历排版失败')); waiting = left; next(); return; }
        const done = running; running = undefined;
        if (++used >= RENEW_AFTER) { worker!.terminate(); worker = undefined; }
        if (waiting.length) waiting = [...done, ...waiting]; // 排的时候又改了：等最新那份
        else for (const one of done) one.resolve({ pdf: data.pdf });
        next();
      };
    }
    worker.postMessage({ id, doc: typstDoc(running.at(-1)!.resume) });
  }
  return {
    print(resume: ComposedResume): Promise<ResumePdf> {
      const missing = missingGlyphs(resume);
      if (missing.length) return Promise.resolve({ missing });
      return new Promise((resolve, reject) => { waiting.push({ resume, resolve, reject }); next(); });
    },
    close: () => stop(new Error('已关闭')),
  };
}
