// 生成改动清单。状态放在主页面最外层：要等几十秒，这中间切到别的页面再回来还看得到，也不会再点一次、重复花钱。
import { useRef, useState } from 'react';
import { MissingResumeError, withTailoring, type EngineApi, type EngineOptions, type Job, type Lang } from '../../contracts';
import { readProfile, readSettings, updateJobs } from '../../storage';
import { tryLock } from '../../storage/lock';

export interface Tailoring {
  /** 正在生成的岗位 id */
  working: readonly string[];
  /** 岗位 id → 上次生成的结果：出了什么错，或者有几条与原文不符被移除 */
  results: Readonly<Record<string, { error?: string; dropped?: number }>>;
  /** 换上了新清单返回 true */
  generate: (job: Job, lang: Lang) => Promise<boolean>;
}

export function useTailoring(engineFactory: (opts: EngineOptions) => EngineApi): Tailoring {
  const [working, setWorking] = useState<string[]>([]);
  const [results, setResults] = useState<Tailoring['results']>({});
  /** 连点两下时画面还没更新，靠这个挡住 */
  const running = useRef(new Set<string>());

  async function generate(job: Job, lang: Lang): Promise<boolean> {
    if (running.current.has(job.id)) return false;
    running.current.add(job.id); setWorking([...running.current]);
    const report = (result: { error?: string; dropped?: number }) => setResults(current => ({ ...current, [job.id]: result }));
    report({});
    try {
      const [settings, profile] = await Promise.all([readSettings(), readProfile()]);
      if (!profile.resumes[lang]) throw new MissingResumeError(lang);
      if (!settings.apiKey) throw new Error('请先填写 API key。');
      const apiKey = settings.apiKey;
      const done = await tryLock(`tailor:${job.id}`, async () => {
        const result = await engineFactory({ apiKey }).buildTailoring({ jd: job.jd, profile, lang });
        // 成功了才换掉旧清单，失败时已做的决定都还在
        await updateJobs([job.id], latest => withTailoring(latest, result));
        report({ dropped: result.dropped });
      });
      if (!done.ran) report({ error: '另一个页面正在生成这个岗位的修改建议。' });
      return done.ran;
    } catch (problem) {
      report({ error: problem instanceof Error ? problem.message : '生成失败，请重试。' });
      return false;
    } finally {
      running.current.delete(job.id); setWorking([...running.current]);
    }
  }
  return { working, results, generate };
}
