import { notRecognized } from '../../contracts';
// 导入简历、识别内容、换文件、重新识别。规则不在界面里改：识别靠 engine，替换靠 model.ts。
import { useState } from 'react';
import type { EngineApi, Lang, Profile, ProfileField, ResumeDoc } from '../../contracts';
import { readProfile, saveResumeFile } from '../../storage';
import { replaceFields, replaceResume, sameResumeText } from './model';

export type PendingWork = 'reading-resume' | 'splitting-resume' | 'settings';
export const errorText = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。';

export function useResumeImport({ lang, savedKey, engine, change, setPending, setNotice }: {
  lang: Lang; savedKey: string | null; engine: () => EngineApi; change: (next: Profile) => Promise<boolean>;
  setPending: (work: PendingWork) => void; setNotice: (text: string) => void;
}) {
  const [splitErrors, setSplitErrors] = useState<Partial<Record<Lang, string>>>({});
  /** 换上来的简历文字和原来不一样，等用户决定要不要重新识别 */
  const [changedResume, setChangedResume] = useState<ResumeDoc>();
  async function splitResume(resume: ResumeDoc, keep: readonly ProfileField[] = []) {
    setPending('splitting-resume');
    setSplitErrors(errors => ({ ...errors, [resume.lang]: undefined }));
    try {
      if (!savedKey) throw new Error('请先填写 API key。');
      if (!resume.text.trim()) throw new Error('请先导入简历原文。');
      const fields = await engine().splitFields(resume);
      const latest = await readProfile();
      const original = latest.resumes[resume.lang];
      if (original?.importedAt !== resume.importedAt || original.text !== resume.text) {
        throw new Error('简历原文已更新，请刷新页面后重新识别简历。');
      }
      const next = replaceFields(latest, resume, fields, keep);
      if (await change(next)) {
        const count = next.fields.filter(field => field.lang === resume.lang || field.lang === 'shared').length;
        setNotice(`已识别 ${count} 项内容，请逐项核对。`);
      }
    } catch (problem) {
      setSplitErrors(errors => ({ ...errors, [resume.lang]: errorText(problem) }));
    }
  }
  async function importResume(resume: ResumeDoc) {
    // 第一次导入这种语言：姓名、电话这些中英共用的，手动改过的留着
    const latest = await readProfile(); const next = replaceResume(latest, resume);
    const keep = latest.fields.filter(field => field.lang === 'shared' && field.userEdited);
    if (await change({ ...next, fields: [...next.fields, ...keep.filter(one => !next.fields.some(field => field.id === one.id))] })) await splitResume(resume, keep);
  }
  /** 选了一份简历文件。第一次导入：识别内容、存成网申上传的文件，一次做完。换一份：只换文件，文字变了再问要不要重新识别 */
  async function pickResume(file: File) {
    if (!/\.(docx|pdf)$/i.test(file.name)) throw new Error('请选择 .docx 或 .pdf 文件。');
    const read = async () => engine().extractResumeText({ data: await file.arrayBuffer(), fileName: file.name, lang });
    const before = await readProfile();
    // 还没识别出内容的，没有东西会被冲掉，和第一次导入一样
    if (!before.resumes[lang] || notRecognized(before, lang)) {
      const resume = await read();
      // 存不下（太大）不挡着导入，导完再说明
      let unsaved = '';
      const kept = await saveResumeFile(file).catch(problem => { unsaved = errorText(problem); return undefined; });
      await importResume({ ...resume, ...(kept ? { file: kept } : {}) });
      if (unsaved) throw new Error(`简历内容已导入，文件未保存：${unsaved}`);
      return;
    }
    setChangedResume(undefined);
    const kept = await saveResumeFile(file);
    const keep = async (more: Partial<ResumeDoc> = {}) => {
      const latest = await readProfile(); const resume = latest.resumes[lang];
      return !!resume && await change({ ...latest, resumes: { ...latest.resumes, [lang]: { ...resume, ...more, file: kept } } });
    };
    let next: ResumeDoc;
    try { next = await read(); } catch (problem) {
      if (await keep()) throw new Error(`文件已更换，简历内容未更新：${errorText(problem)}`);
      return;
    }
    const same = sameResumeText(before.resumes[lang].text, next.text);
    if (!await keep(same ? { fileName: file.name } : {})) return;
    if (same) setNotice('简历文件已保存，以后填网申时自动上传。');
    else setChangedResume({ ...next, file: kept });
  }
  /** 先识别，成功了才换掉旧内容：识别失败时，手动改过的都还在 */
  async function rereadResume() {
    if (!changedResume) return;
    if (!savedKey) throw new Error('请先填写 API key。');
    const before = (await readProfile()).resumes[changedResume.lang];
    const fields = await engine().splitFields(changedResume);
    const latest = await readProfile(); const now = latest.resumes[changedResume.lang];
    // 识别的几十秒里，别的页面可能导入了备份、换了或删了简历，不能盖掉
    if (now?.importedAt !== before?.importedAt || now?.text !== before?.text) { setChangedResume(undefined); throw new Error('简历已在别处更新，本次识别结果未使用。'); }
    if (!await change(replaceFields(replaceResume(latest, changedResume), changedResume, fields))) return;
    setChangedResume(undefined); setSplitErrors(errors => ({ ...errors, [changedResume.lang]: undefined }));
    setNotice('已按新简历更新内容，请逐项核对。');
  }
  const reset = () => { setSplitErrors({}); setChangedResume(undefined); };
  return { splitErrors, changedResume, keepOld: () => setChangedResume(undefined), splitResume, importResume, pickResume, rereadResume, reset };
}
