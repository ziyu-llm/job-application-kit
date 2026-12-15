// 给已经收进来的岗位生成匹配度。状态放在主页面最外层：要等几十秒，这中间切到别的页面再回来还看得到。
import { useRef, useState } from 'react';
import { NoResumeError, NO_RESUME_MESSAGE, type EngineApi, type EngineOptions, type Job } from '../../contracts';
import { readProfile, readSettings, updateJobs } from '../../storage';
import { matchJob } from '../sidepanel/model';

export interface MatchProblem { text: string; /** 去哪补 */ fix?: 'key' | 'resume' }
export interface JobMatch {
  working: readonly string[];
  problems: Readonly<Record<string, MatchProblem>>;
  generate: (job: Job) => Promise<void>;
}

export function useJobMatch(engineFactory: (opts: EngineOptions) => EngineApi): JobMatch {
  const [working, setWorking] = useState<string[]>([]);
  const [problems, setProblems] = useState<Record<string, MatchProblem>>({});
  /** 连点两下时画面还没更新，靠这个挡住，不重复花钱 */
  const running = useRef(new Set<string>());

  async function generate(job: Job) {
    if (running.current.has(job.id)) return;
    running.current.add(job.id); setWorking([...running.current]);
    setProblems(({ [job.id]: _old, ...rest }) => rest);
    const fail = (problem: MatchProblem) => setProblems(current => ({ ...current, [job.id]: problem }));
    try {
      const [profile, settings] = await Promise.all([readProfile(), readSettings()]);
      if (!settings.apiKey) { fail({ text: '生成匹配度需要 API key。', fix: 'key' }); return; }
      const result = await matchJob(job, profile, engineFactory({ apiKey: settings.apiKey }));
      // 只补匹配度和空着的名字：生成的几十秒里，用户可能已经在别处改了这个岗位
      await updateJobs([job.id], latest => ({ ...latest, match: result.match, company: latest.company.trim() || result.company, role: latest.role.trim() || result.role }));
    } catch (problem) {
      fail(problem instanceof NoResumeError ? { text: NO_RESUME_MESSAGE, fix: 'resume' } : { text: problem instanceof Error ? problem.message : '匹配度生成失败，请重试。' });
    } finally {
      running.current.delete(job.id); setWorking([...running.current]);
    }
  }
  return { working, problems, generate };
}
