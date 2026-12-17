import { carryOver, hasResume, MissingResumeError, startDraft, withTailoring, type EngineApi, type EngineOptions, type Job, type Lang } from '../../contracts';
import { readJobs, readProfile, readSettings } from '../../storage';
import { useGenerator, type Generator } from './useGenerator';

export type Tailoring = Generator<[lang: Lang]>;

/** 生成改动清单。成功了才换掉旧清单，失败时已做的决定都还在 */
export function useTailoring(engineFactory: (opts: EngineOptions) => EngineApi): Tailoring {
  return useGenerator('tailor', '另一个页面正在生成这个岗位的修改建议。', async (job, lang: Lang) => {
    const [settings, profile] = await Promise.all([readSettings(), readProfile()]);
    if (!hasResume(profile, lang)) throw new MissingResumeError(lang);
    if (!settings.apiKey) throw new Error('请先填写 API key。');
    const start = (await readJobs()).find(x => x.id === job.id) ?? job;
    const draftOf = (x: Job) => x.resumeDraft?.doc.lang === lang ? x.resumeDraft : undefined;
    const before = draftOf(start) ?? startDraft(profile, lang, start);
    const result = await engineFactory({ apiKey: settings.apiKey }).buildTailoring({ jd: job.jd, profile, lang });
    return { dropped: result.dropped, put: latest => {
      const next = withTailoring(latest, result); const now = draftOf(latest);
      // 等的时候又在简历上改了字：搬到新的一份上，不丢
      const resumeDraft = now && carryOver(before, now, startDraft(profile, lang, next));
      return resumeDraft ? { ...next, resumeDraft } : next;
    } };
  });
}
