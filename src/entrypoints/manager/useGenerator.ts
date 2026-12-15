// 给一个岗位生成内容（改动清单、面试题库）。状态放在主页面最外层：要等几十秒到几分钟，
// 这中间切到别的页面再回来还看得到，也不会再点一次、重复花钱。
import { useRef, useState } from 'react';
import type { Job } from '../../contracts';
import { tryLock } from '../../storage/lock';

/** 上次生成的结果：出了什么错，或者有几条没有依据被移除 */
export interface GeneratorResult { error?: string; dropped?: number }
export interface Generator<Args extends unknown[]> {
  /** 正在生成的岗位 id */
  working: readonly string[];
  /** 按岗位 id 取 */
  results: Readonly<Record<string, GeneratorResult>>;
  /** 生成好、存下来了返回 true */
  generate: (job: Job, ...args: Args) => Promise<boolean>;
}

/** work 生成并存好，返回移除了几条；存之前出错，旧内容都还在 */
export function useGenerator<Args extends unknown[]>(lock: string, busyElsewhere: string, work: (job: Job, ...args: Args) => Promise<number>): Generator<Args> {
  const [working, setWorking] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, GeneratorResult>>({});
  /** 连点两下时画面还没更新，靠这个挡住 */
  const running = useRef(new Set<string>());

  async function generate(job: Job, ...args: Args): Promise<boolean> {
    if (running.current.has(job.id)) return false;
    running.current.add(job.id); setWorking([...running.current]);
    const report = (result: GeneratorResult) => setResults(current => ({ ...current, [job.id]: result }));
    report({});
    try {
      const done = await tryLock(`${lock}:${job.id}`, async () => report({ dropped: await work(job, ...args) }));
      if (!done.ran) report({ error: busyElsewhere });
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
