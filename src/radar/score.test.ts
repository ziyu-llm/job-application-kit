// 岗位雷达打分（任务单 09、16）：边来边打、只打有全文的、判过不重判、不合格的自动再打一次。全部用假的模型回复，不花钱。
import { describe, expect, it, vi } from 'vitest';
import { MATCH_DIMENSIONS, matchVerdict, overallScore, radarTotal, type RadarBatchResult, type RadarData, type RadarJob, type RadarScoreInput, type RadarScoreResult } from '../contracts';
import { radarPageView, pruneRadar } from './radar';
import { batchesOf, createScorer, scoreCost, scoreTodo, withScores, type ScoreBatch } from './score';

const today = '2026-12-11';
const job = (n: number, company = 'NVIDIA'): RadarJob => ({
  id: `${company}:j${String(n).padStart(2, '0')}`, company, title: `Fixture Role ${n}`, location: 'China, Shanghai', postedOn: '2026-12-10', url: `https://example.com/${n}`, detailUrl: `https://example.com/${n}/detail`,
});
/** n 个岗位，都今天第一次见到、都拉到了全文 */
function radar(n: number, extra: Partial<RadarData> = {}): RadarData {
  const jobs = Array.from({ length: n }, (_, i) => job(i));
  return {
    seen: Object.fromEntries(jobs.map(j => [j.id, today])), jobs,
    details: Object.fromEntries(jobs.map(j => [j.id, `虚构岗位描述 ${j.id}`])), ...extra,
  };
}
const result = (score: number, pass = true): RadarScoreResult => ({
  dimensions: MATCH_DIMENSIONS.map((dimension, i) => ({ dimension, score: score + i })), aiRelated: pass, newGradOk: true, category: 'tech', reason: '虚构理由。', summary: '虚构摘要。',
});
/** 假的模型：每个岗位按编号给分；pass 决定通不通过 */
const fakeScore = (pass: (id: string) => boolean = () => true) => vi.fn<ScoreBatch>(async jobs =>
  ({ scores: Object.fromEntries(jobs.map(j => [j.id, result(40 + Number(j.id.slice(-2)), pass(j.id))])), problems: {} }));

function scorerFor(data: RadarData, scoreBatch: ScoreBatch) {
  const state = { data, progress: [] as [number, number][], errors: [] as unknown[] };
  const scorer = createScorer({
    today, now: () => '2026-12-11T08:00:00.000Z', scoreBatch, save: async batch => { state.data = withScores(state.data, batch); },
    onProgress: (done, total) => { state.progress.push([done, total]); }, onError: problem => { state.errors.push(problem); },
  });
  return { state, scorer };
}
/** 全部交进去、等打完 */
async function run(data: RadarData, scoreBatch: ScoreBatch): Promise<{ data: RadarData }> {
  const { state, scorer } = scorerFor(data, scoreBatch);
  scorer.offer(data);
  await scorer.finish();
  return { data: state.data };
}
const settle = () => new Promise(ok => setTimeout(ok, 0));

describe('分批打分', () => {
  it('25 个岗位分成 3 次调用（10、10、5），每个岗位都存下分数和摘要', async () => {
    const scoreBatch = fakeScore();
    const { data } = await run(radar(25), scoreBatch);
    expect(scoreBatch.mock.calls.map(([jobs]) => jobs.length)).toEqual([10, 10, 5]);
    expect(Object.keys(data.scores!)).toHaveLength(25);
    expect(data.scores!['NVIDIA:j03']).toMatchObject({ summary: '虚构摘要。', reason: '虚构理由。', scoredAt: '2026-12-11T08:00:00.000Z' });
    // 送去打分的带上公司、岗位名、地点和全文
    expect(scoreBatch.mock.calls[0]![0][0]).toEqual({ id: 'NVIDIA:j00', company: 'NVIDIA', title: 'Fixture Role 0', location: 'China, Shanghai', text: '虚构岗位描述 NVIDIA:j00' });
  });

  it('总分和结论档由程序算，和匹配度同一套算法（overallScore、matchVerdict）', async () => {
    const { data } = await run(radar(3), fakeScore());
    const score = data.scores!['NVIDIA:j02']!;
    // 4 个维度 42、43、44、45 → 平均 43.5 → 44
    expect(radarTotal(score)).toBe(44);
    expect(radarTotal(score)).toBe(overallScore({ dimensions: score.dimensions }));
    expect(matchVerdict(radarTotal(score))).toBe('moderate');
  });

  it('全文还没拉到的岗位不送去打分，等拉到再打', async () => {
    const data = radar(5);
    delete data.details!['NVIDIA:j01'];
    delete data.details!['NVIDIA:j04'];
    expect(scoreTodo(data, today).map(j => j.id)).toEqual(['NVIDIA:j00', 'NVIDIA:j02', 'NVIDIA:j03']);
    const scoreBatch = fakeScore();
    const after = await run(data, scoreBatch);
    expect(scoreBatch.mock.calls[0]![0].map(j => j.id)).toEqual(['NVIDIA:j00', 'NVIDIA:j02', 'NVIDIA:j03']);
    expect(Object.keys(after.data.scores!).sort()).toEqual(['NVIDIA:j00', 'NVIDIA:j02', 'NVIDIA:j03']);
    // 拉到全文以后再打
    const later = { ...after.data, details: { ...after.data.details, 'NVIDIA:j01': '虚构全文' } };
    expect(scoreTodo(later, today).map(j => j.id)).toEqual(['NVIDIA:j01']);
  });

  it('判过的岗位（通过、没通过的都算）第二次不再送去打分', async () => {
    const first = await run(radar(12), fakeScore(id => id < 'NVIDIA:j06'));
    const scoreBatch = fakeScore();
    await run(first.data, scoreBatch);
    expect(scoreBatch).not.toHaveBeenCalled();
    expect(scoreTodo(first.data, today)).toEqual([]);
  });

  it('14 天以外、不查的公司的岗位不打分', () => {
    const data = radar(2);
    data.jobs[0] = { ...data.jobs[0]!, postedOn: '2026-11-20' };
    expect(scoreTodo(data, today).map(j => j.id)).toEqual(['NVIDIA:j01']);
    expect(scoreTodo({ ...data, off: ['NVIDIA'] }, today)).toEqual([]);
  });

  it('岗位过了 14 天被删掉时，它的分数一起删', () => {
    const data = radar(2, { scores: { 'NVIDIA:j00': { ...result(50), scoredAt: 'x' }, 'NVIDIA:j01': { ...result(50), scoredAt: 'x' } } });
    data.jobs[0] = { ...data.jobs[0]!, postedOn: '2026-11-20' };
    expect(Object.keys(pruneRadar(data, today).scores!)).toEqual(['NVIDIA:j01']);
  });
});

describe('只显示通过的、按总分从高到低', () => {
  it('没通过的不显示，底部数字是今天新出现、没通过的个数；没打分的也不显示', async () => {
    // j00..j09：编号是单数的没通过（5 个）；另有 2 个没全文、没打分
    const base = radar(12);
    delete base.details!['NVIDIA:j10'];
    delete base.details!['NVIDIA:j11'];
    const { data } = await run(base, fakeScore(id => Number(id.slice(-2)) % 2 === 0));
    const view = radarPageView(data, today, 1);
    expect(view.total).toBe(5);
    expect(view.hiddenToday).toBe(5);
    expect(view.unscored).toBe(2);
    // 总分 = 编号 + 41.5 四舍五入，编号大的分高
    expect(view.sections[0]!.rows.map(r => r.job.id)).toEqual(['NVIDIA:j08', 'NVIDIA:j06', 'NVIDIA:j04', 'NVIDIA:j02', 'NVIDIA:j00']);
    expect(view.sections[0]!.rows.map(r => r.score)).toEqual([50, 48, 46, 44, 42]);
  });

  it('跟 AI 不沾边、应届不能投，任何一项不通过都不显示', () => {
    const data = radar(3, { scores: {
      'NVIDIA:j00': { ...result(60), scoredAt: 'x' },
      'NVIDIA:j01': { ...result(90), aiRelated: false, scoredAt: 'x' },
      'NVIDIA:j02': { ...result(90), newGradOk: false, scoredAt: 'x' },
    } });
    const view = radarPageView(data, today, 1);
    expect(view.sections.flatMap(s => s.rows).map(r => r.job.id)).toEqual(['NVIDIA:j00']);
    expect(view.hiddenToday).toBe(2);
  });

  it('以前见过、今天没通过的不算进「今天新出现」那个数', () => {
    const data = radar(2, { scores: { 'NVIDIA:j00': { ...result(60, false), scoredAt: 'x' }, 'NVIDIA:j01': { ...result(60, false), scoredAt: 'x' } } });
    data.seen['NVIDIA:j00'] = '2026-12-09';
    expect(radarPageView(data, today, 1).hiddenToday).toBe(1);
  });
});

describe('边拉边打', () => {
  /** 前 n 个岗位拉到了全文 */
  const fetched = (n: number, total = 25): RadarData => { const all = radar(total); return { ...all, details: Object.fromEntries(Object.entries(all.details!).slice(0, n)) }; };

  it('攒够 10 个就开始打，不等全部拉完；剩下不够 10 个的最后一起打；同一个岗位不重复送', async () => {
    const scoreBatch = fakeScore();
    const { state, scorer } = scorerFor(radar(25), scoreBatch);
    for (let n = 1; n <= 9; n++) scorer.offer(fetched(n));
    expect(scoreBatch).not.toHaveBeenCalled();
    scorer.offer(fetched(10));
    expect(scoreBatch).toHaveBeenCalledTimes(1);
    await settle();
    expect(Object.keys(state.data.scores!)).toHaveLength(10);
    for (let n = 11; n <= 25; n++) scorer.offer(fetched(n));
    await scorer.finish();
    expect(scoreBatch.mock.calls.map(([jobs]) => jobs.length)).toEqual([10, 10, 5]);
    const sent = scoreBatch.mock.calls.flatMap(([jobs]) => jobs.map(j => j.id));
    expect(new Set(sent).size).toBe(25);
    expect(state.progress.at(-1)).toEqual([25, 25]);
  });

  it('最多同时打 2 批', async () => {
    let now = 0; let most = 0;
    const scoreBatch = vi.fn<ScoreBatch>(async jobs => {
      most = Math.max(most, ++now); await settle(); now--;
      return { scores: Object.fromEntries(jobs.map(j => [j.id, result(60)])), problems: {} };
    });
    const { data } = await run(radar(65), scoreBatch);
    expect(scoreBatch).toHaveBeenCalledTimes(7);
    expect(most).toBe(2);
    expect(Object.keys(data.scores!)).toHaveLength(65);
  });
});

describe('不合格的岗位', () => {
  const reply = (jobs: RadarScoreInput[], bad: (id: string) => boolean): RadarBatchResult => ({
    scores: Object.fromEntries(jobs.filter(j => !bad(j.id)).map(j => [j.id, result(60)])),
    problems: Object.fromEntries(jobs.filter(j => bad(j.id)).map(j => [j.id, '回复里漏了这个岗位'])),
  });

  it('一批里 1 个不合格：另外 9 个照样留下，只把那 1 个自动再打一次；原因记着', async () => {
    let n = 0;
    const scoreBatch = vi.fn<ScoreBatch>(async jobs => { const first = ++n === 1; return reply(jobs, id => first && id === 'NVIDIA:j03'); });
    const { state, scorer } = scorerFor(radar(10), scoreBatch);
    scorer.offer(radar(10));
    await scorer.finish();
    expect(scoreBatch.mock.calls.map(([jobs]) => jobs.map(j => j.id))[1]).toEqual(['NVIDIA:j03']);
    expect(scoreBatch).toHaveBeenCalledTimes(2);
    expect(Object.keys(state.data.scores!)).toHaveLength(10);
    expect(state.data.scoreProblems).toEqual({ 'NVIDIA:j03': '回复里漏了这个岗位' });
    expect(state.progress.at(-1)).toEqual([10, 10]);
  });

  it('再打一次还不合格：不再打第三次，不当成没通过，下次查的时候重来', async () => {
    const scoreBatch = vi.fn<ScoreBatch>(async jobs => reply(jobs, id => id === 'NVIDIA:j03'));
    const { data } = await run(radar(10), scoreBatch);
    expect(scoreBatch).toHaveBeenCalledTimes(2);
    expect(data.scores!['NVIDIA:j03']).toBeUndefined();
    expect(radarPageView(data, today, 1)).toMatchObject({ hiddenToday: 0, unscored: 1 });
    expect(scoreTodo(data, today).map(j => j.id)).toEqual(['NVIDIA:j03']);
  });

  it('整批都不合格：拆成 5 个一批再打', async () => {
    let n = 0;
    const scoreBatch = vi.fn<ScoreBatch>(async jobs => { const first = ++n === 1; return reply(jobs, () => first); });
    const { data } = await run(radar(10), scoreBatch);
    expect(scoreBatch.mock.calls.map(([jobs]) => jobs.length)).toEqual([10, 5, 5]);
    expect(Object.keys(data.scores!)).toHaveLength(10);
  });

  it('岗位过了 14 天，不合格的原因一起删', () => {
    const data = radar(2, { scoreProblems: { 'NVIDIA:j00': 'x', 'NVIDIA:j01': 'y' } });
    data.jobs[0] = { ...data.jobs[0]!, postedOn: '2026-11-20' };
    expect(pruneRadar(data, today).scoreProblems).toEqual({ 'NVIDIA:j01': 'y' });
  });
});

describe('调用本身失败（网络、key）', () => {
  it('马上告诉界面，不再开始新的；正在打的照样存下，最后把错误抛出去', async () => {
    let n = 0;
    const scoreBatch = vi.fn<ScoreBatch>(async jobs => {
      if (++n === 1) throw new Error('无法连接 Claude');
      await settle();
      return { scores: Object.fromEntries(jobs.map(j => [j.id, result(60)])), problems: {} };
    });
    const { state, scorer } = scorerFor(radar(45), scoreBatch);
    scorer.offer(radar(45));
    await Promise.resolve(); await settle();
    expect(state.errors).toHaveLength(1);
    scorer.offer(radar(45));
    await expect(scorer.finish()).rejects.toThrow('无法连接 Claude');
    expect(scoreBatch).toHaveBeenCalledTimes(2);
    expect(Object.keys(state.data.scores!)).toHaveLength(10);
  });
});

describe('大约多少钱', () => {
  it('100 个岗位约 1.5 美元，没有岗位是 0', () => {
    expect(scoreCost(100)).toBeCloseTo(1.5);
    expect(scoreCost(25)).toBeCloseTo(0.39);
    expect(scoreCost(0)).toBe(0);
    expect(batchesOf([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});
