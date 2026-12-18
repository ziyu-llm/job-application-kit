// 上传、粘贴、更换、重新识别简历。怎么并进资料见 resume-merge.ts；识别靠 engine。
import { useRef, useState } from 'react';
import { notRecognized, resumeFileProblem, type EngineApi, type Lang, type Profile, type ProfileField, type ResumeDoc } from '../../contracts';
import { readProfile, readSettings, saveResumeFile } from '../../storage';
import { sameResumeText } from './model';
import { compareResume, countChanged, mergeResume, type Difference } from './resume-merge';

export type PendingWork = 'reading-resume' | 'tidying-resume' | 'splitting-resume' | 'settings';
export const errorText = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。';

/** 识别完、等用户逐条选的那一份 */
export interface ResumeReview { lang: Lang; differences: Difference[]; /** 第一次导入：不冲突的已经填进去了 */ first: boolean; resume: ResumeDoc; found: ProfileField[]; picked?: File }
/** 没成功的说明。picked：换上来的文件，可以只换文件、不动内容 */
export interface ResumeProblem { text: string; picked?: File }

export function useResumeImport({ lang, engine, change, setPending, setNotice }: {
  lang: Lang; /** 不调模型的（读文件）不用给 key */ engine: (apiKey?: string) => EngineApi; change: (next: Profile, still?: (latest: Profile) => boolean) => Promise<boolean>;
  setPending: (work: PendingWork | null) => void; setNotice: (text: string) => void;
}) {
  const [problems, setProblems] = useState<Partial<Record<Lang, ResumeProblem>>>({});
  const [review, setReview] = useState<ResumeReview>();
  /** 正在做一件：连点不重复识别，免得多花钱 */
  const working = useRef(false);
  /** 更换时整理好的那一份，中英文各记各的：识别没成功、点重试时接着用，不再调一次模型 */
  const tidied = useRef<Partial<Record<Lang, { file: File; resume: ResumeDoc }>>>({});
  /** 每次调模型前读本机现在的 key：别的页面删掉或换了 key，这一页不能还用打开时的那个 */
  const keyNow = async () => (await readSettings()).apiKey;
  async function only(work: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setProblems(now => ({ ...now, [lang]: undefined })); setReview(undefined);
    try { await work(); } catch (problem) { setProblems(now => ({ ...now, [lang]: { text: errorText(problem) } })); }
    finally { working.current = false; setPending(null); }
  }
  async function recognize(resume: ResumeDoc) {
    const apiKey = await keyNow();
    if (!apiKey) throw new Error('请先填写 API key。');
    if (!resume.text.trim()) throw new Error('简历中没有文字，请换一份文件或粘贴文字。');
    setPending('splitting-resume');
    return engine(apiKey).splitFields(resume);
  }
  /** 第一次导入这种语言，或者上次没识别成：先存好原文和文件，再识别。没识别成，原文也在，能直接重试 */
  /** was：开始导入时本机这种语言的简历（没有就是 undefined）。存的时候已经不是它了，说明别处换过，不存 */
  async function fill(resume: ResumeDoc, unsaved = '', was?: { resume: ResumeDoc | undefined }) {
    const before = await readProfile();
    const same = (latest: Profile) => !was || JSON.stringify(latest.resumes[lang]) === JSON.stringify(was.resume);
    if (!await change({ ...before, resumes: { ...before.resumes, [lang]: resume } }, same)) return;
    let count: number; let left: Difference[];
    try {
      const found = await recognize(resume);
      const latest = await readProfile(); const now = latest.resumes[lang];
      if (now?.importedAt !== resume.importedAt || now.text !== resume.text) throw new Error('简历已在别处更新，本次识别结果未使用。');
      left = compareResume(latest, resume, found);
      const next = mergeResume(latest, now, found); count = countChanged(latest, next);
      if (!await change(next, latest => latest.resumes[lang]?.importedAt === resume.importedAt && latest.resumes[lang]?.text === resume.text)) return;
      if (left.length) setReview({ lang, differences: left, first: true, resume: now, found });
    } catch (problem) { throw new Error([errorText(problem), unsaved].filter(Boolean).join(' ')); }
    if (!left.length) setNotice(count ? `已从简历填入 ${count} 项内容，请核对。` : '简历中没有识别出可填入的内容。');
    if (unsaved) throw new Error(unsaved);
  }
  /** 资料里已经有识别出来的内容：先比出不同，用户选完才动资料和文件 */
  async function compare(resume: ResumeDoc, picked?: File) {
    let found: ProfileField[];
    try { found = await recognize(resume); } catch (problem) { setProblems(now => ({ ...now, [lang]: { text: errorText(problem), picked } })); return; }
    const differences = compareResume(await readProfile(), resume, found);
    const next: ResumeReview = { lang, differences, first: false, resume, found, picked };
    delete tidied.current[lang];
    if (differences.length) setReview(next); else if (await apply(next, {})) setNotice(picked ? '简历已更换，内容与现有资料一致。' : '识别完成，内容与现有资料一致。');
  }
  async function apply({ resume, found, picked, first }: ResumeReview, picks: Record<string, boolean>): Promise<boolean> {
    const file = picked ? await saveResumeFile(picked) : undefined;
    const latest = await readProfile(); const now = latest.resumes[resume.lang];
    if (!now || (!picked && now.text !== resume.text)) throw new Error('简历已在别处更新，本次识别结果未使用。');
    const doc = file ? { ...resume, file } : { ...resume, file: now.file, fileName: now.fileName };
    const next = mergeResume(latest, doc, found, picks, first);
    return change(next, after => !!after.resumes[resume.lang] && (!!picked || after.resumes[resume.lang]!.text === resume.text));
  }
  const upload = (file: File) => only(async () => {
    if (!/\.(docx|pdf)$/i.test(file.name)) throw new Error('请选择 .docx 或 .pdf 文件。');
    setPending('reading-resume');
    const before = await readProfile(); const first = !before.resumes[lang] || notRecognized(before, lang);
    const tooBig = resumeFileProblem(file);
    if (tooBig && !first) throw new Error(tooBig);
    const data = await file.arrayBuffer();
    const read = () => engine().extractResumeText({ data, fileName: file.name, lang });
    /** PDF 对照页面整理一遍（调 1 次模型，任务单 22）。没填 key 的不整理，后面识别时会提示去填 */
    const tidy = async (resume: ResumeDoc) => {
      const apiKey = resume.origin === 'pdf' ? await keyNow() : null;
      if (!apiKey) return resume;
      setPending('tidying-resume');
      const done = await engine(apiKey).tidyResume({ resume, data });
      tidied.current[lang] = { file, resume: done };
      return done;
    };
    if (first) {
      const resume = await tidy(await read());
      // 读取、整理的这一会儿，别处换了这份简历（导入了备份、另一个页面导入了）：不拿这一份盖掉
      if (JSON.stringify((await readProfile()).resumes[lang]) !== JSON.stringify(before.resumes[lang])) throw new Error('简历已在别处更新，本次导入未使用。');
      // 存不下（太大）不挡着导入，导完再说明
      const kept = tooBig ? undefined : await saveResumeFile(file);
      await fill({ ...resume, ...(kept ? { file: kept } : {}) }, tooBig ? `文件未保存，网申时无法自动上传：${tooBig}` : '', { resume: before.resumes[lang] });
      return;
    }
    // 上次整理好了、识别没成功，重试的还是那个文件：直接识别
    const ready = tidied.current[lang]?.file === file ? tidied.current[lang].resume : undefined;
    if (ready) return compare(ready, file);
    let resume: ResumeDoc;
    try {
      resume = await read();
      const old = before.resumes[lang]!;
      // 和上次读出来的一样：只换文件，不再调模型。以前导入的 PDF 没整理过（没有 read），往下走整理一遍
      const untidied = resume.origin === 'pdf' && !!await keyNow() && old.read === undefined;
      if (!untidied && sameResumeText(old.read ?? old.text, resume.text)) {
        // 字一样、以前没记过每行怎么摆的（任务单 21 以前导入的 Word），顺手补上
        if (await swap(file, old.read === undefined && old.text === resume.text ? resume.marks : undefined)) setNotice('简历文件已更换，内容没有变化。');
        return;
      }
      resume = await tidy(resume);
    } catch (problem) { setProblems(now => ({ ...now, [lang]: { text: errorText(problem), picked: file } })); return; }
    await compare(resume, file);
  });
  /** 只换文件，资料不动 */
  async function swap(file: File, marks?: ResumeDoc['marks']): Promise<boolean> {
    const kept = await saveResumeFile(file); const latest = await readProfile(); const resume = latest.resumes[lang];
    return !!resume && change({ ...latest, resumes: { ...latest.resumes, [lang]: { ...resume, ...(marks ? { marks } : {}), file: kept, fileName: file.name } } });
  }
  return {
    problems, review, upload,
    paste: (text: string) => only(() => fill({ lang, text, origin: 'paste', warnings: [], importedAt: new Date().toISOString() })),
    swapOnly: (file: File) => only(async () => { if (await swap(file)) setNotice('简历文件已更换，资料没有改动。'); }),
    reread: () => only(async () => {
      const now = await readProfile(); const resume = now.resumes[lang]; if (!resume) return;
      await (notRecognized(now, lang) ? fill(resume) : compare(resume));
    }),
    /** 用户选完了。没存成返回原因，弹窗留着能再试，识别不用重来 */
    confirm: async (picks: Record<string, boolean>): Promise<string | null> => {
      const now = review; if (!now || working.current) return null;
      working.current = true;
      try { if (!await apply(now, picks)) return '保存失败，请重试。'; setReview(undefined); setNotice('资料已更新。'); return null; }
      catch (problem) { return errorText(problem); }
      finally { working.current = false; }
    },
    cancel: () => setReview(undefined),
    reset: () => { setProblems({}); setReview(undefined); tidied.current = {}; },
  };
}
