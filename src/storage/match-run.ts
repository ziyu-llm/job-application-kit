// 给一个岗位生成匹配度的整个过程。主页面和后台（浮窗里点的）共用：谁在跑、出了什么错都记在 session 里，两边都看得到。
// 关掉浮窗、网页跳走不影响后台；后台真被 Chrome 停掉时，锁会自动放开，读的时候就知道是断了（ADR 0009）。
import { browser } from 'wxt/browser';
import { isMatchV2, NoResumeError, NO_RESUME_MESSAGE, STORAGE_KEYS, type EngineApi, type Job } from '../contracts';
import { readJobs, readProfile, readSettings, updateJobs } from './index';
import { tryLock } from './lock';

export interface MatchProblem { text: string; /** 去哪补 */ fix?: 'key' | 'resume' }
/** problem 是 null = 正在生成；有值 = 上次没成功。at 是写下的时间：值没变 Chrome 不通知，中断后重试浮窗会看不到 */
type Entry = { problem: MatchProblem | null; at: number };
export interface MatchRuns { working: string[]; problems: Record<string, MatchProblem> }

const RUN = 'matchRun:'; const LATE = 'matchLate:';
const lockOf = (jobId: string) => `match:${jobId}`;
const put = (key: string, value: unknown) => browser.storage.session.set({ [key]: value });

/** 只补匹配度和空着的名字：生成的几十秒里，用户可能已经在别处改了这个岗位。岗位描述被改过的不存：分数和现在的描述对不上 */
async function save(result: Job): Promise<'saved' | 'gone' | 'changed'> {
  let found: 'saved' | 'gone' | 'changed' = 'gone';
  await updateJobs([result.id], latest => { found = latest.jd.text === result.jd.text ? 'saved' : 'changed'; return found === 'changed' ? latest : { ...latest, match: result.match, company: latest.company.trim() || result.company, role: latest.role.trim() || result.role }; });
  return found;
}

/** 出错时返回原因；生成好了、早就有了返回 null。同一个岗位同时只跑一个，不重复花钱 */
export async function runMatch(jobId: string, engineFor: (apiKey: string) => EngineApi): Promise<MatchProblem | null> {
  const done = await tryLock(lockOf(jobId), async (): Promise<MatchProblem | null> => {
    const job = (await readJobs()).find(one => one.id === jobId);
    if (!job || isMatchV2(job.match)) { await browser.storage.session.remove(RUN + jobId); return null; }
    // 删掉时生成好的那份还没补回来：直接用，不再花一次钱
    if (await recoverMatch(jobId)) { await browser.storage.session.remove(RUN + jobId); return null; }
    await put(RUN + jobId, { problem: null, at: Date.now() } satisfies Entry);
    const fail = async (problem: MatchProblem) => { await put(RUN + jobId, { problem, at: Date.now() } satisfies Entry); return problem; };
    try {
      const [profile, { apiKey }] = await Promise.all([readProfile(), readSettings()]);
      if (!apiKey) return await fail({ text: '生成匹配度需要 API key。', fix: 'key' });
      const { company, role, summary } = await engineFor(apiKey).buildMatch({ jd: job.jd, profile });
      const result = { ...job, company, role, match: summary };
      // 生成时岗位被删掉了：先留着，撤销删除时补回去，不用再花一次钱
      const saved = await save(result);
      if (saved === 'changed') return await fail({ text: '岗位描述已修改，请重新生成匹配度。' });
      if (saved === 'gone') await put(LATE + jobId, result);
      await browser.storage.session.remove(RUN + jobId);
      return null;
    } catch (problem) {
      return await fail(problem instanceof NoResumeError ? { text: NO_RESUME_MESSAGE, fix: 'resume' } : { text: problem instanceof Error ? problem.message : '匹配度生成失败，请重试。' });
    }
  });
  return done.ran ? done.value : { text: '另一个页面正在生成这个岗位的匹配度。' };
}

/** 撤销删除以后调。补上了分数就返回 true */
export async function recoverMatch(jobId: string): Promise<boolean> {
  const result = (await browser.storage.session.get(LATE + jobId))[LATE + jobId] as Job | undefined;
  if (!result) return false;
  const saved = await save(result);
  if (saved !== 'gone') await browser.storage.session.remove(LATE + jobId);
  return saved === 'saved';
}

export async function readMatchRuns(): Promise<MatchRuns> {
  const entries = Object.entries(await browser.storage.session.get(null)).filter(([key]) => key.startsWith(RUN)).map(([key, value]) => [key.slice(RUN.length), value as Entry] as const);
  const runs: MatchRuns = { working: [], problems: {} };
  if (!entries.length) return runs;
  const held = entries.some(([, entry]) => !entry.problem) ? (await navigator.locks.query()).held ?? [] : [];
  // 缺的 key、简历补上以后，这条提醒就过时了
  const fixed = { key: !!(await readSettings()).apiKey, resume: Object.values((await readProfile()).resumes).some(Boolean) };
  for (const [id, { problem }] of entries) {
    if (problem?.fix && fixed[problem.fix]) continue;
    if (problem) runs.problems[id] = problem;
    // 写着正在生成、锁却没人拿着：后台被停掉了，或者那个页面关了
    else if (held.some(lock => lock.name === lockOf(id))) runs.working.push(id);
    else runs.problems[id] = { text: '生成中断，请重试。' };
  }
  return runs;
}
const FIXES = [STORAGE_KEYS.settings, STORAGE_KEYS.profile].map(key => key.slice('local:'.length));
export function watchMatchRuns(callback: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => { if (Object.keys(changes).some(key => area === 'session' ? key.startsWith(RUN) : area === 'local' && FIXES.includes(key))) callback(); };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
