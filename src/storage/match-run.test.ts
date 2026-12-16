// 后台、主页面共用的「生成匹配度」。岗位、人物都是虚构的
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { NoResumeError, type EngineApi, type Job } from '../contracts';
import { matchFixture } from '../entrypoints/sidepanel/match.test-fixtures';
import { readJobs, updateJobs, writeJobs, writeSettings } from './index';
import { readMatchRuns, recoverMatch, runMatch } from './match-run';

const job: Job = { id: 'one', company: '', role: '', lang: 'zh', jd: { id: 'jd:one', kind: 'jd', lang: 'zh', text: '虚构岗位描述' }, interviewNotes: [], stage: 'collected', createdAt: '' };
const buildMatch = vi.fn<EngineApi['buildMatch']>();
const engine = () => ({ buildMatch }) as unknown as EngineApi;
const done = { company: '星野科技', role: '语音算法工程师', summary: matchFixture() };
const hold = () => { let finish!: () => void; buildMatch.mockImplementationOnce(() => new Promise(ok => { finish = () => ok(done); })); return () => finish(); };
const asked = () => vi.waitFor(() => expect(buildMatch).toHaveBeenCalled());

beforeEach(async () => { fakeBrowser.reset(); buildMatch.mockReset().mockResolvedValue(done); await writeSettings({ apiKey: 'fixture-only' }); await writeJobs([job]); });
afterEach(() => vi.restoreAllMocks());

it('生成的时候看得到在跑；好了就存下来，补上空着的名字', async () => {
  const finish = hold(); const run = runMatch('one', engine); await asked();
  expect(await readMatchRuns()).toEqual({ working: ['one'], problems: {} });
  finish(); expect(await run).toBeNull();
  expect((await readJobs())[0]).toMatchObject({ company: '星野科技', role: '语音算法工程师', match: { version: 2 } });
  expect(await readMatchRuns()).toEqual({ working: [], problems: {} });
});
it('同时点两次、好了以后再点，都只调用一次', async () => {
  const finish = hold(); const first = runMatch('one', engine); await asked();
  expect((await runMatch('one', engine))?.text).toContain('另一个页面正在生成'); finish(); await first;
  expect(await runMatch('one', engine)).toBeNull(); expect(buildMatch).toHaveBeenCalledTimes(1);
});
it('后台被停掉：写着正在生成、锁却没人拿着，就是断了；能重试', async () => {
  await fakeBrowser.storage.session.set({ 'matchRun:one': { problem: null } });
  expect((await readMatchRuns()).problems.one?.text).toBe('生成中断，请重试。');
  expect(await runMatch('one', engine)).toBeNull(); expect((await readMatchRuns()).problems).toEqual({});
});
it('没有 key、没有简历、断网：岗位都还在，说得出原因和去哪补', async () => {
  await writeSettings({ apiKey: null }); expect(await runMatch('one', engine)).toMatchObject({ fix: 'key' }); expect(buildMatch).not.toHaveBeenCalled();
  expect((await readMatchRuns()).problems.one?.fix).toBe('key');
  await writeSettings({ apiKey: 'fixture-only' }); expect((await readMatchRuns()).problems).toEqual({}); // 填好 key 就不再提醒
  buildMatch.mockRejectedValueOnce(new NoResumeError()); expect(await runMatch('one', engine)).toMatchObject({ fix: 'resume' });
  buildMatch.mockRejectedValueOnce(new Error('无法连接 Claude')); await runMatch('one', engine);
  expect((await readMatchRuns()).problems.one).toEqual({ text: '无法连接 Claude' }); expect(await readJobs()).toEqual([job]);
});
it('生成时岗位被删、又撤销：补回去，不再花钱', async () => {
  const finish = hold(); const run = runMatch('one', engine); await asked();
  await updateJobs(['one'], () => null); finish(); await run; expect(await readJobs()).toEqual([]);
  await writeJobs([job]); await recoverMatch('one');
  expect((await readJobs())[0]?.match).toMatchObject({ version: 2 }); expect(buildMatch).toHaveBeenCalledTimes(1);
});
it('重试时状态要变：Chrome 只在值变了时才通知浮窗', async () => {
  const before = { problem: null }; await fakeBrowser.storage.session.set({ 'matchRun:one': before });
  let finish!: () => void; buildMatch.mockImplementationOnce(() => new Promise(ok => { finish = () => ok({ company: '', role: '', summary: matchFixture() }); }));
  const run = runMatch('one', engine); await vi.waitFor(() => expect(buildMatch).toHaveBeenCalled());
  expect((await fakeBrowser.storage.session.get('matchRun:one'))['matchRun:one']).not.toEqual(before); finish(); await run;
});
it('分数已经生成过、还没补回去：直接用，不再花钱', async () => {
  const [one] = await readJobs(); await fakeBrowser.storage.session.set({ 'matchLate:one': { ...one, match: matchFixture() } });
  expect(await runMatch('one', engine)).toBeNull(); expect(buildMatch).not.toHaveBeenCalled(); expect((await readJobs())[0]!.match).toBeTruthy();
});
it('生成时岗位描述被改了：不存对不上的分数，说清楚', async () => {
  const finish = hold(); const run = runMatch('one', engine); await asked();
  await updateJobs(['one'], latest => ({ ...latest, jd: { ...latest.jd, text: '改过的描述' } })); finish();
  expect((await run)?.text).toContain('岗位描述已修改'); expect((await readJobs())[0]?.match).toBeUndefined();
});
