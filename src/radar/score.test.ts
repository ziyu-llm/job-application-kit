// 岗位雷达打分（任务单 09）：分批、只打有全文的、判过不重判、每天上限、格式不对下次重来。全部用假的模型回复，不花钱。
import { describe, expect, it, vi } from 'vitest';
import { MATCH_DIMENSIONS, matchVerdict, overallScore, RadarFormatError, radarTotal, estimateScoreCost, type RadarData, type RadarJob, type RadarScoreInput, type RadarScoreResult } from '../contracts';
import { radarPageView, pruneRadar } from './radar';
import { runScoring, scorePlan, scoreTodo, type ScoreBatch } from './score';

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
const fakeScore = (pass: (id: string) => boolean = () => true) => vi.fn<ScoreBatch>(async (jobs: RadarScoreInput[]) =>
  Object.fromEntries(jobs.map(j => [j.id, result(40 + Number(j.id.slice(-2)), pass(j.id))])));
const run = (data: RadarData, scoreBatch: ScoreBatch, opts: { maxCalls?: number; count?: boolean } = {}) =>
  runScoring(data, { today, now: () => '2026-12-11T08:00:00.000Z', scoreBatch, save: async () => {}, maxCalls: opts.maxCalls ?? Infinity, count: opts.count ?? true });

describe('分批打分', () => {
  it('25 个岗位分成 3 次调用（10、10、5），每个岗位都存下分数和摘要', async () => {
    const scoreBatch = fakeScore();
    const { data, calls } = await run(radar(25), scoreBatch);
    expect(calls).toBe(3);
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
    const second = await run(first.data, scoreBatch);
    expect(scoreBatch).not.toHaveBeenCalled();
    expect(second.calls).toBe(0);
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

describe('格式不对', () => {
  it('回复格式不对的那一批算没打分（不当成没通过），下次重来；别的批照常', async () => {
    let n = 0;
    const scoreBatch = vi.fn<ScoreBatch>(async jobs => {
      n++;
      if (n === 2) throw new RadarFormatError();
      return Object.fromEntries(jobs.map(j => [j.id, result(60)]));
    });
    const { data, calls, formatFailed, formatFailedJobs } = await run(radar(25), scoreBatch);
    expect(calls).toBe(3);
    expect(formatFailed).toBe(1);
    // 界面上说的是岗位数，不说调用次数
    expect(formatFailedJobs).toBe(10);
    expect(Object.keys(data.scores!)).toHaveLength(15);
    // 第二批的 10 个没有记成「判过」，也不算进没显示的个数；下次重来的就是这 10 个
    const second = scoreBatch.mock.calls[1]![0].map(j => j.id);
    expect(second.every(id => data.scores![id] === undefined)).toBe(true);
    expect(radarPageView(data, today, 1).hiddenToday).toBe(0);
    expect(radarPageView(data, today, 1).unscored).toBe(10);
    expect(scoreTodo(data, today).map(j => j.id)).toEqual(second);
    // 格式不对也花了钱，算进今天的次数
    expect(data.scoreCalls).toEqual({ day: today, count: 3 });
  });

  it('调用本身失败（网络、key）：存下已经打完的，错误照样抛出去，这次没花钱不算次数', async () => {
    let n = 0;
    const saved: RadarData[] = [];
    const scoreBatch = vi.fn<ScoreBatch>(async jobs => {
      if (++n === 2) throw new Error('无法连接 Claude');
      return Object.fromEntries(jobs.map(j => [j.id, result(60)]));
    });
    await expect(runScoring(radar(25), { today, now: () => 'x', scoreBatch, save: async d => { saved.push(d); }, maxCalls: Infinity, count: true })).rejects.toThrow('无法连接 Claude');
    expect(Object.keys(saved.at(-1)!.scores!)).toHaveLength(10);
    expect(saved.at(-1)!.scoreCalls).toEqual({ day: today, count: 1 });
  });
});

describe('花钱的上限', () => {
  it('第一次运行：先问（还没跑过），这一次不受每天 5 次限制、不计次数', async () => {
    const plan = scorePlan(radar(65), today);
    expect(plan).toMatchObject({ firstRun: true, pending: 65, calls: 7, autoCalls: 0 });
    expect(plan.cost).toBeCloseTo(estimateScoreCost([10, 10, 10, 10, 10, 10, 5]));
    const scoreBatch = fakeScore();
    const { data, calls } = await run(radar(65), scoreBatch, { count: false });
    expect(calls).toBe(7);
    expect(data.scoreCalls).toBeUndefined();
  });

  it('第一次运行以后：一天最多自动 5 次，第 6 次不会自动发出，剩下的留到第二天', async () => {
    const data = radar(70, { firstScoreDone: true });
    const plan = scorePlan(data, today);
    expect(plan).toMatchObject({ firstRun: false, calls: 7, autoCalls: 5 });
    const scoreBatch = fakeScore();
    const after = await run(data, scoreBatch, { maxCalls: plan.autoCalls });
    expect(scoreBatch).toHaveBeenCalledTimes(5);
    expect(after.data.scoreCalls).toEqual({ day: today, count: 5 });
    // 今天用完了：不再自动发；「继续打分」写的是剩下 2 次、20 个岗位的估算
    const left = scorePlan(after.data, today);
    expect(left).toMatchObject({ pending: 20, calls: 2, autoCalls: 0, usedToday: 5 });
    expect(left.cost).toBeCloseTo(estimateScoreCost([10, 10]));
    // 第二天又能自动打
    expect(scorePlan(after.data, '2026-12-12')).toMatchObject({ autoCalls: 2, usedToday: 0 });
  });

  it('今天已经用了 3 次：只能再自动发 2 次', () => {
    expect(scorePlan(radar(70, { firstScoreDone: true, scoreCalls: { day: today, count: 3 } }), today).autoCalls).toBe(2);
    expect(scorePlan(radar(70, { firstScoreDone: true, scoreCalls: { day: '2026-12-10', count: 5 } }), today).autoCalls).toBe(5);
  });

  it('今天已经打完几个：按打分时间的本机日期数（超过 50 个的弹窗里写）', () => {
    const at = (d: number) => new Date(2026, 11, d, 12).toISOString();
    const s = (d: number) => ({ ...result(60), scoredAt: at(d) });
    const data = radar(4, { firstScoreDone: true, scores: { 'NVIDIA:j00': s(11), 'NVIDIA:j01': s(11), 'NVIDIA:j02': s(10) } });
    expect(scorePlan(data, today)).toMatchObject({ scoredToday: 2, pending: 1 });
  });

  it('没有要打分的：0 次、0 元', () => {
    expect(scorePlan(radar(0), today)).toMatchObject({ pending: 0, calls: 0, cost: 0 });
  });
});
