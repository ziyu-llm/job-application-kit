import { interviewGaps, interviewLang, withInterviewPack, type EngineApi, type EngineOptions } from '../../contracts';
import { readProfile, readSettings, updateJobs } from '../../storage';
import { useGenerator, type Generator } from './useGenerator';

export type InterviewPackGenerator = Generator<[]>;

/** 生成模拟面试题库。成功了才换掉旧题库，练习标记跟着旧题库一起去掉 */
export function useInterviewPack(engineFactory: (opts: EngineOptions) => EngineApi): InterviewPackGenerator {
  return useGenerator('interview', '另一个页面正在生成这个岗位的题库。', async job => {
    const [settings, profile] = await Promise.all([readSettings(), readProfile()]);
    if (!settings.apiKey) throw new Error('请先填写 API key。');
    const result = await engineFactory({ apiKey: settings.apiKey }).buildInterviewPack({
      jd: job.jd, notes: job.interviewNotes, gaps: interviewGaps(job), profile, lang: interviewLang(job),
    });
    await updateJobs([job.id], latest => withInterviewPack(latest, result));
    return result.dropped;
  });
}
