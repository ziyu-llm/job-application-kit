// 后台生成开放题回答。岗位、题目、人物都是虚构的
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { eng } from '../../tests/fixtures/personas/eng';
import type { AnswerAsk, EngineApi, Job, OpenAnswer } from '../contracts';
import { answerKey, readAnswerRuns, recoverAnswers, runAnswer } from './answer-run';
import { readJobs, updateJobs, writeJobs, writeProfile, writeSettings } from './index';

const job: Job = { id: 'one', company: '星野科技', role: '', lang: 'zh', jd: { id: 'jd:one', kind: 'jd', lang: 'zh', text: '虚构岗位描述' }, interviewNotes: [], stage: 'collected', createdAt: '' };
const ask: AnswerAsk = { jobId: 'one', lang: 'zh', question: '为什么想加入我们', limit: { max: 300, unit: 'chars' } };
const answer = (extra: Partial<OpenAnswer> = {}): OpenAnswer => ({ id: 'a1', question: ask.question, lang: 'zh', limit: ask.limit, sentences: [{ id: 'answer:a1:0', text: '虚构回答。', sources: [] }] as unknown as OpenAnswer['sentences'], createdAt: '', ...extra });
const build = vi.fn<EngineApi['buildOpenAnswer']>();
const engine = () => ({ buildOpenAnswer: build }) as unknown as EngineApi;
const hold = (result = answer()) => { let finish!: () => void; build.mockImplementationOnce(() => new Promise(ok => { finish = () => ok({ answer: result }); })); return () => finish(); };
const asked = () => vi.waitFor(() => expect(build).toHaveBeenCalled());
const answers = async () => (await readJobs())[0]?.openAnswers;

beforeEach(async () => { fakeBrowser.reset(); build.mockReset().mockResolvedValue({ answer: answer() }); await writeSettings({ apiKey: 'fixture-only' }); await writeProfile(eng); await writeJobs([job]); });
afterEach(() => vi.restoreAllMocks());

it('生成时看得到在跑，好了存进岗位；别的题不受影响', async () => {
  const finish = hold(); const run = runAnswer(ask, engine); await asked();
  expect(await readAnswerRuns()).toEqual({ working: [answerKey(ask)], problems: {} });
  finish(); expect(await run).toBeNull(); expect(await answers()).toEqual([answer()]);
  expect(build).toHaveBeenCalledWith(expect.objectContaining({ question: ask.question, limit: ask.limit, lang: 'zh', jd: job.jd }));
  await runAnswer({ ...ask, question: '讲一个项目' }, () => ({ buildOpenAnswer: async () => ({ answer: answer({ id: 'a2', question: '讲一个项目' }) }) }) as unknown as EngineApi); expect(await answers()).toHaveLength(2);
});
it('连点两次只调用一次；已有回答时不重复花钱，点「重新生成」才换', async () => {
  const finish = hold(); const first = runAnswer(ask, engine); await asked(); expect((await runAnswer(ask, engine))?.text).toContain('正在生成'); finish(); await first;
  expect(await runAnswer(ask, engine)).toBeNull(); expect(build).toHaveBeenCalledTimes(1);
  build.mockResolvedValueOnce({ answer: answer({ id: 'a9' }) }); await runAnswer({ ...ask, again: true }, engine); expect((await answers())!.map(a => a.id)).toEqual(['a9']);
});
it('里面有自己写的内容：不覆盖；确认过「放弃修改」才换', async () => {
  await writeJobs([{ ...job, openAnswers: [answer({ userText: '我自己写的' })] }]);
  expect((await runAnswer({ ...ask, again: true }, engine))?.text).toContain('修改'); expect(build).not.toHaveBeenCalled();
  await runAnswer({ ...ask, again: true, dropOwn: '我自己写的' }, engine); expect((await answers())![0]!.userText).toBeUndefined();
});
it('生成途中用户改了回答：留用户改的', async () => {
  await writeJobs([{ ...job, openAnswers: [answer()] }]); const finish = hold(answer({ id: 'a9' })); const run = runAnswer({ ...ask, again: true }, engine); await asked();
  await updateJobs(['one'], now => ({ ...now, openAnswers: [answer({ userText: '刚写的' })] })); finish();
  expect((await run)?.text).toContain('未替换'); expect((await answers())![0]).toMatchObject({ id: 'a1', userText: '刚写的' });
});
it('生成途中别的页面又告诉了 AI 新情况：不丢，提醒再生成一次', async () => {
  await writeJobs([{ ...job, openAnswers: [answer({ notes: ['甲'] })] }]); const finish = hold(answer({ id: 'a9', notes: ['甲'] })); const run = runAnswer({ ...ask, again: true }, engine); await asked();
  await updateJobs(['one'], now => ({ ...now, openAnswers: [answer({ notes: ['甲', '乙'] })] })); finish();
  expect((await run)?.text).toContain('再'); expect((await answers())![0]).toMatchObject({ id: 'a9', notes: ['甲', '乙'] });
});
it('没有 key、没有这种语言的简历：说得出去哪补，补好就不再提醒', async () => {
  await writeSettings({ apiKey: null }); expect(await runAnswer(ask, engine)).toMatchObject({ fix: 'key' });
  await writeSettings({ apiKey: 'fixture-only' }); expect((await readAnswerRuns()).problems).toEqual({});
  await writeProfile({ ...eng, resumes: { en: eng.resumes.en } as typeof eng.resumes }); expect(await runAnswer(ask, engine)).toMatchObject({ fix: 'resume', text: expect.stringContaining('中文简历') });
  expect((await readAnswerRuns()).problems[answerKey(ask)]?.fix).toBe('resume'); // 有英文简历不算补上了
  await writeProfile(eng); expect((await readAnswerRuns()).problems).toEqual({}); expect(build).not.toHaveBeenCalled();
});
it('断网后能重试；后台被停掉认得出来', async () => {
  build.mockRejectedValueOnce(new Error('无法连接 Claude')); await runAnswer(ask, engine); expect((await readAnswerRuns()).problems[answerKey(ask)]!.text).toBe('无法连接 Claude');
  expect(await runAnswer(ask, engine)).toBeNull(); expect(await answers()).toHaveLength(1);
  await fakeBrowser.storage.session.set({ [`answerRun:${answerKey({ ...ask, question: '另一题' })}`]: { problem: null, at: 1 } });
  expect((await readAnswerRuns()).problems[answerKey({ ...ask, question: '另一题' })]?.text).toBe('生成中断，请重试。');
});
it('生成时岗位被删、又撤销：补回去，不再花钱', async () => {
  const finish = hold(); const run = runAnswer(ask, engine); await asked(); await updateJobs(['one'], () => null); finish(); await run;
  await writeJobs([job]); await recoverAnswers('one'); expect(await answers()).toEqual([answer()]);
});
