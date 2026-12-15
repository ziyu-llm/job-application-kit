// 给已经收进来的岗位生成匹配度。状态放在主页面最外层：要等几十秒，这中间切到别的页面再回来还看得到。
import { useRef, useState } from 'react';
import { NoResumeError, NO_RESUME_MESSAGE, type EngineApi, type EngineOptions, type Job } from '../../contracts';
import { readProfile, readSettings, updateJobs } from '../../storage';
import { tryLock } from '../../storage/lock';
import { matchJob } from '../sidepanel/model';

export interface MatchProblem { text: string; /** 去哪补 */ fix?: 'key' | 'resume' }
export interface JobMatch {
  working: readonly string[];
  problems: Readonly<Record<string, MatchProblem>>;
  /** 出错时返回原因；已经在生成的不重复，返回 null */
  generate: (job: Job) => Promise<MatchProblem | null>;
  /** 撤销删除以后调：删掉期间生成好的匹配度补回去，不用再花一次钱 */
  recover: (jobId: string) => Promise<void>;
}

export function useJobMatch(engineFactory: (opts: EngineOptions) => EngineApi): JobMatch {
  const [working, setWorking] = useState<string[]>([]);
  const [problems, setProblems] = useState<Record<string, MatchProblem>>({});
  /** 连点两下时画面还没更新，靠这个挡住，不重复花钱 */
  const running = useRef(new Set<string>());
  /** 生成好时岗位已经被删掉的结果 */
  const late = useRef(new Map<string, Job>());

  /** 只补匹配度和空着的名字：生成的几十秒里，用户可能已经在别处改了这个岗位。返回岗位还在不在 */
  async function save(result: Job) {
    let found = false;
    await updateJobs([result.id], latest => { found = true; return { ...latest, match: result.match, company: latest.company.trim() || result.company, role: latest.role.trim() || result.role }; });
    return found;
  }
  async function recover(jobId: string) {
    const result = late.current.get(jobId);
    if (result && await save(result)) late.current.delete(jobId);
  }

  async function generate(job: Job): Promise<MatchProblem | null> {
    if (running.current.has(job.id)) return null;
    running.current.add(job.id); setWorking([...running.current]);
    setProblems(({ [job.id]: _old, ...rest }) => rest);
    const fail = (problem: MatchProblem) => { setProblems(current => ({ ...current, [job.id]: problem })); return problem; };
    try {
      const [profile, settings] = await Promise.all([readProfile(), readSettings()]);
      if (!settings.apiKey) return fail({ text: '生成匹配度需要 API key。', fix: 'key' });
      const apiKey = settings.apiKey;
      const done = await tryLock(`match:${job.id}`, async () => {
        const result = await matchJob(job, profile, engineFactory({ apiKey }));
        if (!await save(result)) late.current.set(job.id, result);
      });
      return done.ran ? null : fail({ text: '另一个页面正在生成这个岗位的匹配度。' });
    } catch (problem) {
      return fail(problem instanceof NoResumeError ? { text: NO_RESUME_MESSAGE, fix: 'resume' } : { text: problem instanceof Error ? problem.message : '匹配度生成失败，请重试。' });
    } finally {
      running.current.delete(job.id); setWorking([...running.current]);
    }
  }
  return { working, problems, generate, recover };
}
