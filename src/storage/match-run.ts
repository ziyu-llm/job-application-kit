// 给一个岗位生成匹配度的整个过程。主页面和后台（浮窗里点的）共用，状态怎么记见 runs.ts
import { isMatchV2, NoResumeError, NO_RESUME_MESSAGE, type EngineApi, type Job } from '../contracts';
import { readJobs, readProfile, readSettings, updateJobs } from './index';
import { createRuns, lateSlot, type RunProblem, type Runs } from './runs';

export type MatchProblem = RunProblem;
export type MatchRuns = Runs;
const runs = createRuns('match');
export const readMatchRuns = runs.read;
export const watchMatchRuns = runs.watch;
const late = (jobId: string) => lateSlot<Job>(`matchLate:${jobId}`);

/** 只补匹配度和空着的名字：生成的几十秒里，用户可能已经在别处改了这个岗位。岗位描述被改过的不存：分数和现在的描述对不上 */
async function save(result: Job): Promise<'saved' | 'gone' | 'changed'> {
  let found: 'saved' | 'gone' | 'changed' = 'gone';
  await updateJobs([result.id], latest => { found = latest.jd.text === result.jd.text ? 'saved' : 'changed'; return found === 'changed' ? latest : { ...latest, match: result.match, company: latest.company.trim() || result.company, role: latest.role.trim() || result.role }; });
  return found;
}

/** 出错时返回原因；生成好了、早就有了返回 null。同一个岗位同时只跑一个，不重复花钱 */
export const runMatch = (jobId: string, engineFor: (apiKey: string) => EngineApi): Promise<MatchProblem | null> => runs.run(jobId, '另一个页面正在生成这个岗位的匹配度。', async begin => {
  const job = (await readJobs()).find(one => one.id === jobId);
  // 删掉时生成好的那份还没补回来：直接用，不再花一次钱
  if (!job || isMatchV2(job.match) || await recoverMatch(jobId)) return null;
  await begin();
  const [profile, { apiKey }] = await Promise.all([readProfile(), readSettings()]);
  if (!apiKey) return { text: '生成匹配度需要 API key。', fix: 'key' };
  const { company, role, summary } = await engineFor(apiKey).buildMatch({ jd: job.jd, profile });
  const result = { ...job, company, role, match: summary };
  const saved = await save(result);
  if (saved === 'changed') return { text: '岗位描述已修改，请重新生成匹配度。' };
  if (saved === 'gone') await late(jobId).write(result);
  return null;
}, error => error instanceof NoResumeError ? { text: NO_RESUME_MESSAGE, fix: 'resume' } : { text: error instanceof Error ? error.message : '匹配度生成失败，请重试。' });

/** 撤销删除以后调。补上了分数就返回 true */
export async function recoverMatch(jobId: string): Promise<boolean> {
  const result = await late(jobId).read();
  if (!result) return false;
  const saved = await save(result);
  if (saved !== 'gone') await late(jobId).clear();
  return saved === 'saved';
}
