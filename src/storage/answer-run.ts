// 给一道开放题生成回答的整个过程，在后台跑。办法和匹配度一样，见 runs.ts
import { hasResume, MissingResumeError, openAnswerText, type AnswerAsk, type EngineApi, type Job, type OpenAnswer } from '../contracts';
import { answerTo, hasOwnWriting, withOpenAnswer } from './answers';
import { readJobs, readProfile, readSettings, updateJobs } from './index';
import { withLock } from './lock';
import { createRuns, lateSlot, type RunProblem } from './runs';

/** 一个岗位、一种语言、一道题是一件事 */
export const answerKey = ({ jobId, lang, question }: Pick<AnswerAsk, 'jobId' | 'lang' | 'question'>) => `${jobId}|${lang}|${question.trim()}`;
const runs = createRuns('answer');
export const readAnswerRuns = runs.read;
export const watchAnswerRuns = runs.watch;
export const clearAnswerRun = runs.clear;
const late = (jobId: string) => lateSlot<OpenAnswer[]>(`answerLate:${jobId}`);

export const runAnswer = (ask: AnswerAsk, engineFor: (apiKey: string) => EngineApi): Promise<RunProblem | null> => runs.run(answerKey(ask), '这道题正在生成。', async begin => {
  const { jobId, lang, again } = ask; const question = ask.question.trim();
  const find = async () => (await readJobs()).find(one => one.id === jobId);
  let job = await find();
  if (!job) return null;
  if (await recoverAnswers(jobId)) job = (await find()) ?? job;
  if (answerTo(job, question, lang) && !again) return null;
  const keep = (now: Job) => hasOwnWriting(now, question, lang) && openAnswerText(answerTo(now, question, lang)!) !== ask.dropOwn;
  if (keep(job)) return { text: '回答中有你修改过的内容，未重新生成。' };
  await begin();
  const [profile, { apiKey }] = await Promise.all([readProfile(), readSettings()]);
  if (!hasResume(profile, lang)) throw new MissingResumeError(lang);
  if (!apiKey) return { text: '生成回答需要 API key。', fix: 'key' };
  // 用户告诉过 AI 的情况每次都带上；打磨时把现在这一版也给它，在上面改
  const now = answerTo(job, question, lang);
  const result = await engineFor(apiKey).buildOpenAnswer({
    jd: job.jd, profile, lang, question, limit: ask.limit, notes: now?.notes ?? [],
    ...(ask.polish && now ? { previous: openAnswerText(now) } : {}),
  });
  let found: 'gone' | 'kept' | 'saved' = 'gone'; let missed = false;
  await updateJobs([jobId], latest => {
    if (keep(latest)) { found = 'kept'; return latest; }
    found = 'saved';
    // 生成期间别的页面又告诉了 AI 新情况：补充只会越来越多，存最新的那份，这一版还没用上的提醒用户再生成
    const told = answerTo(latest, question, lang)?.notes ?? [];
    missed = told.length > (now?.notes?.length ?? 0);
    return withOpenAnswer(latest, told.length ? { ...result, answer: { ...result.answer, notes: told } } : result);
  });
  if (found as string === 'kept') return { text: '生成期间你修改了回答，已保留你的版本，未替换。' };
  if (missed) return { text: '生成期间你又告诉了 AI 新的情况，这一版还没用上，请再点「按补充重新生成」。' };
  // 两道题可能同时生成完，排队写
  if (found as string === 'gone') await withLock(`answerLate:${jobId}`, async () => late(jobId).write([...(await late(jobId).read() ?? []), result.answer]));
  return null;
}, error => error instanceof MissingResumeError ? { text: error.message, fix: 'resume', lang: error.lang } : { text: error instanceof Error ? error.message : '回答生成失败，请重试。' });

/** 撤销删除以后调：把删除期间生成好的补回去。补上了返回 true */
export async function recoverAnswers(jobId: string): Promise<boolean> {
  const answers = await late(jobId).read();
  if (!answers?.length) return false;
  let saved = false;
  await updateJobs([jobId], latest => { saved = true; return answers.reduce((job, answer) => hasOwnWriting(job, answer.question, answer.lang) ? job : withOpenAnswer(job, { answer }), latest); });
  if (saved) await late(jobId).clear();
  return saved;
}
