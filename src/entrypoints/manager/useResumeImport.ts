// 上传、粘贴、更换、重新识别简历。怎么并进资料见 resume-merge.ts；识别靠 engine。
import { useRef, useState } from 'react';
import { notRecognized, resumeFileProblem, type EngineApi, type Lang, type Profile, type ProfileField, type ResumeDoc } from '../../contracts';
import { readProfile, saveResumeFile } from '../../storage';
import { sameResumeText } from './model';
import { compareResume, countChanged, mergeResume, type Difference } from './resume-merge';

export type PendingWork = 'reading-resume' | 'splitting-resume' | 'settings';
export const errorText = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。';

/** 识别完、等用户逐条选的那一份 */
export interface ResumeReview { lang: Lang; differences: Difference[]; /** 第一次导入：不冲突的已经填进去了 */ first: boolean; resume: ResumeDoc; found: ProfileField[]; picked?: File }
/** 没成功的说明。picked：换上来的文件，可以只换文件、不动内容 */
export interface ResumeProblem { text: string; picked?: File }

export function useResumeImport({ lang, savedKey, engine, change, setPending, setNotice }: {
  lang: Lang; savedKey: string | null; engine: () => EngineApi; change: (next: Profile) => Promise<boolean>;
  setPending: (work: PendingWork | null) => void; setNotice: (text: string) => void;
}) {
  const [problems, setProblems] = useState<Partial<Record<Lang, ResumeProblem>>>({});
  const [review, setReview] = useState<ResumeReview>();
  /** 正在做一件：连点不重复识别，免得多花钱 */
  const working = useRef(false);
  async function only(work: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setProblems(now => ({ ...now, [lang]: undefined })); setReview(undefined);
    try { await work(); } catch (problem) { setProblems(now => ({ ...now, [lang]: { text: errorText(problem) } })); }
    finally { working.current = false; setPending(null); }
  }
  async function recognize(resume: ResumeDoc) {
    if (!savedKey) throw new Error('请先填写 API key。');
    if (!resume.text.trim()) throw new Error('简历中没有文字，请换一份文件或粘贴文字。');
    setPending('splitting-resume');
    return engine().splitFields(resume);
  }
  /** 第一次导入这种语言，或者上次没识别成：先存好原文和文件，再识别。没识别成，原文也在，能直接重试 */
  async function fill(resume: ResumeDoc, unsaved = '') {
    const before = await readProfile();
    if (!await change({ ...before, resumes: { ...before.resumes, [lang]: resume } })) return;
    let count: number; let left: Difference[];
    try {
      const found = await recognize(resume);
      const latest = await readProfile(); const now = latest.resumes[lang];
      if (now?.importedAt !== resume.importedAt || now.text !== resume.text) throw new Error('简历已在别处更新，本次识别结果未使用。');
      left = compareResume(latest, resume, found);
      const next = mergeResume(latest, now, found); count = countChanged(latest, next);
      if (!await change(next)) return;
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
    if (differences.length) setReview(next); else if (await apply(next, {})) setNotice(picked ? '简历已更换，内容与现有资料一致。' : '识别完成，内容与现有资料一致。');
  }
  async function apply({ resume, found, picked, first }: ResumeReview, picks: Record<string, boolean>): Promise<boolean> {
    const file = picked ? await saveResumeFile(picked) : undefined;
    const latest = await readProfile(); const now = latest.resumes[resume.lang];
    if (!now || (!picked && now.text !== resume.text)) throw new Error('简历已在别处更新，本次识别结果未使用。');
    const doc = file ? { ...resume, file } : { ...resume, file: now.file, fileName: now.fileName };
    const next = mergeResume(latest, doc, found, picks, first);
    return change(next);
  }
  const upload = (file: File) => only(async () => {
    if (!/\.(docx|pdf)$/i.test(file.name)) throw new Error('请选择 .docx 或 .pdf 文件。');
    setPending('reading-resume');
    const before = await readProfile(); const first = !before.resumes[lang] || notRecognized(before, lang);
    const tooBig = resumeFileProblem(file);
    if (tooBig && !first) throw new Error(tooBig);
    const read = async () => engine().extractResumeText({ data: await file.arrayBuffer(), fileName: file.name, lang });
    if (first) {
      const resume = await read();
      // 存不下（太大）不挡着导入，导完再说明
      const kept = tooBig ? undefined : await saveResumeFile(file);
      await fill({ ...resume, ...(kept ? { file: kept } : {}) }, tooBig ? `文件未保存，网申时无法自动上传：${tooBig}` : '');
      return;
    }
    let resume: ResumeDoc;
    try { resume = await read(); } catch (problem) { setProblems(now => ({ ...now, [lang]: { text: errorText(problem), picked: file } })); return; }
    if (sameResumeText(before.resumes[lang]!.text, resume.text)) { if (await swap(file)) setNotice('简历文件已更换，内容没有变化。'); return; }
    await compare(resume, file);
  });
  /** 只换文件，资料不动 */
  async function swap(file: File): Promise<boolean> {
    const kept = await saveResumeFile(file); const latest = await readProfile(); const resume = latest.resumes[lang];
    return !!resume && change({ ...latest, resumes: { ...latest.resumes, [lang]: { ...resume, file: kept, fileName: file.name } } });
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
    reset: () => { setProblems({}); setReview(undefined); },
  };
}
