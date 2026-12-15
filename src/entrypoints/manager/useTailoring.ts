import { MissingResumeError, withTailoring, type EngineApi, type EngineOptions, type Lang } from '../../contracts';
import { readProfile, readSettings, updateJobs } from '../../storage';
import { useGenerator, type Generator } from './useGenerator';

export type Tailoring = Generator<[lang: Lang]>;

/** 生成改动清单。成功了才换掉旧清单，失败时已做的决定都还在 */
export function useTailoring(engineFactory: (opts: EngineOptions) => EngineApi): Tailoring {
  return useGenerator('tailor', '另一个页面正在生成这个岗位的修改建议。', async (job, lang: Lang) => {
    const [settings, profile] = await Promise.all([readSettings(), readProfile()]);
    if (!profile.resumes[lang]) throw new MissingResumeError(lang);
    if (!settings.apiKey) throw new Error('请先填写 API key。');
    const result = await engineFactory({ apiKey: settings.apiKey }).buildTailoring({ jd: job.jd, profile, lang });
    await updateJobs([job.id], latest => withTailoring(latest, result));
    return result.dropped;
  });
}
