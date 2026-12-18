// 给一个岗位生成内容（改动清单、面试题库）。状态放在主页面最外层：要等几十秒到几分钟，
// 这中间切到别的页面再回来还看得到，也不会再点一次、重复花钱。
import { useRef, useState } from 'react';
import type { Job } from '../../contracts';
import { updateJobs } from '../../storage';
import { tryLock } from '../../storage/lock';

/** 上次生成的结果：出了什么错，或者有几条没有依据被移除 */
export interface GeneratorResult<Args extends unknown[] = unknown[]> { error?: string; dropped?: number; /** 这次用的参数，重试时照旧 */ args?: Args }
export interface Generator<Args extends unknown[]> {
  /** 正在生成的岗位 id */
  working: readonly string[];
  /** 按岗位 id 取 */
  results: Readonly<Record<string, GeneratorResult<Args>>>;
  /** 生成好、存下来了返回 true */
  generate: (job: Job, ...args: Args) => Promise<boolean>;
  /** 撤销删除以后调：删掉期间生成好的补回去，不用再花一次钱 */
  recover: (jobId: string) => Promise<void>;
}

/** 生成好的内容：移除了几条，怎么放进岗位 */
export interface Made { dropped: number; put: (latest: Job) => Job }
const stamp = (job: Job) => JSON.stringify([job.createdAt, job.tailoring?.createdAt ?? null, job.interviewPack?.createdAt ?? null]);
/** 生成成功了才换掉旧内容，出错时旧的都还在 */
export function useGenerator<Args extends unknown[]>(lock: string, busyElsewhere: string, work: (job: Job, ...args: Args) => Promise<Made>): Generator<Args> {
  const [working, setWorking] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, GeneratorResult<Args>>>({});
  /** 连点两下时画面还没更新，靠这个挡住 */
  const running = useRef(new Set<string>());
  /** 生成好时岗位已经被删掉的结果，和点生成时岗位的样子 */
  const late = useRef(new Map<string, { made: Made; start: Job }>());

  async function save(start: Job, made: Made, recovering = false) {
    let found = false;
    // 补回去的时候，回来的得是同一个岗位、建议和题库都还是点生成时那份：撤销删除是这样；导入的备份里同一个岗位带着别的内容，不盖掉
    await updateJobs([start.id], latest => { found = true; return recovering && stamp(latest) !== stamp(start) ? latest : made.put(latest); });
    if (found) late.current.delete(start.id); else late.current.set(start.id, { made, start });
  }
  async function recover(jobId: string) {
    const kept = late.current.get(jobId);
    if (!kept) return;
    // 先取走再存：撤销和「岗位回来了」可能同时来补，只补一次；没存成放回去，下次还能补
    late.current.delete(jobId);
    try { await save(kept.start, kept.made, true); } catch (problem) { late.current.set(jobId, kept); throw problem; }
  }

  async function generate(job: Job, ...args: Args): Promise<boolean> {
    if (running.current.has(job.id)) return false;
    running.current.add(job.id); setWorking([...running.current]);
    const report = (result: GeneratorResult<Args>) => setResults(current => ({ ...current, [job.id]: { ...result, args } }));
    report({});
    try {
      const done = await tryLock(`${lock}:${job.id}`, async () => {
        const made = await work(job, ...args);
        await save(job, made); report({ dropped: made.dropped });
      });
      if (!done.ran) report({ error: busyElsewhere });
      return done.ran;
    } catch (problem) {
      report({ error: problem instanceof Error ? problem.message : '生成失败，请重试。' });
      return false;
    } finally {
      running.current.delete(job.id); setWorking([...running.current]);
    }
  }
  return { working, results, generate, recover };
}
