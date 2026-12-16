// 给已经收进来的岗位生成匹配度。过程在 storage/match-run.ts，和浮窗共用：浮窗里点的、后台在跑的，这里也看得到。
import { useEffect, useRef, useState } from 'react';
import type { EngineApi, EngineOptions, Job } from '../../contracts';
import { recoverAnswers } from '../../storage/answer-run';
import { readMatchRuns, recoverMatch, runMatch, watchMatchRuns, type MatchProblem, type MatchRuns } from '../../storage/match-run';

export type { MatchProblem };
export interface JobMatch {
  working: readonly string[];
  problems: Readonly<Record<string, MatchProblem>>;
  /** 出错时返回原因；已经在生成的不重复，返回 null */
  generate: (job: Job) => Promise<MatchProblem | null>;
  /** 撤销删除以后调：删掉期间生成好的匹配度、开放题回答补回去，不用再花一次钱 */
  recover: (jobId: string) => Promise<unknown>;
}

/** 后台万一被停掉，不会有人来说一声，隔一会儿自己看看 */
const CHECK_EVERY = 5_000;
export function useJobMatch(engineFactory: (opts: EngineOptions) => EngineApi): JobMatch {
  const [mine, setMine] = useState<string[]>([]);
  const [runs, setRuns] = useState<MatchRuns>({ working: [], problems: {} });
  /** 连点两下时画面还没更新，靠这个挡住，不重复花钱 */
  const running = useRef(new Set<string>());
  const latest = useRef(0);
  const look = async () => { const turn = ++latest.current; const next = await readMatchRuns().catch(() => null); if (next && turn === latest.current) setRuns(next); };
  useEffect(() => { void look(); return watchMatchRuns(() => void look()); }, []);
  const waiting = runs.working.length > 0;
  useEffect(() => { if (!waiting) return; const timer = setInterval(() => void look(), CHECK_EVERY); return () => clearInterval(timer); }, [waiting]);

  async function generate(job: Job): Promise<MatchProblem | null> {
    if (running.current.has(job.id)) return null;
    running.current.add(job.id); setMine([...running.current]);
    try { return await runMatch(job.id, apiKey => engineFactory({ apiKey })); }
    finally { await look(); running.current.delete(job.id); setMine([...running.current]); }
  }
  const working = [...new Set([...mine, ...runs.working])];
  return { working, problems: Object.fromEntries(Object.entries(runs.problems).filter(([id]) => !working.includes(id))), generate, recover: jobId => Promise.all([recoverMatch(jobId), recoverAnswers(jobId)]) };
}
