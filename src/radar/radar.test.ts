import { describe, expect, it } from 'vitest';
import { emptyRadar, MATCH_DIMENSIONS, sourceId, type Job, type RadarCategory, type RadarData, type RadarJob, type RadarScore } from '../contracts';
import { applyCheck, cityText, hasDetail, withDetail, collectedFrom, expiresTomorrow, postedText, radarList, radarPageView, todayStatus } from './radar';
import type { SiteResult } from './check';

const job = (id: string, company: string, postedOn: string | null, title = id): RadarJob => ({
  id: `${company}:${id}`, company, title, location: 'China, Shanghai', postedOn, url: `https://example.com/${id}`,
});
const none = { intern: 0, outside: 0, management: 0, old: 0, unreadable: 0 };
const ok = (company: string, jobs: RadarJob[]): SiteResult => ({ company, status: 'ok', jobs, dropped: none });

describe('查完存进本机', () => {
  it('记下见过的岗位和第一次见到的日期；以前见过的不改日期', () => {
    const before: RadarData = { ...emptyRadar(), seen: { 'NVIDIA:a': '2026-12-08' } };
    const after = applyCheck(before, [ok('NVIDIA', [job('a', 'NVIDIA', '2026-12-07'), job('b', 'NVIDIA', '2026-12-09')]), ok('Intel', [])], '2026-12-10T08:00:00.000Z', '2026-12-10');
    expect(after.seen).toEqual({ 'NVIDIA:a': '2026-12-08', 'NVIDIA:b': '2026-12-10' });
    expect(after.jobs.map(j => j.id)).toEqual(['NVIDIA:a', 'NVIDIA:b']);
    expect(after.lastCheck).toEqual({ at: '2026-12-10T08:00:00.000Z', companies: [{ company: 'NVIDIA', status: 'ok', found: 2 }, { company: 'Intel', status: 'ok', found: 0 }] });
  });

  it('一家没拉到时，它上次查到的岗位留着，并记下原因', () => {
    const before: RadarData = { ...emptyRadar(), jobs: [job('old', 'Intel', '2026-12-05'), job('gone', 'NVIDIA', '2026-12-05')] };
    const failed: SiteResult = { company: 'Intel', status: 'rate-limited', jobs: [], dropped: none, error: '请求太多' };
    const after = applyCheck(before, [ok('NVIDIA', [job('new', 'NVIDIA', '2026-12-10')]), failed], '2026-12-10T08:00:00.000Z', '2026-12-10');
    expect(after.jobs.map(j => j.id).sort()).toEqual(['Intel:old', 'NVIDIA:new']);
    expect(after.lastCheck!.companies[1]).toEqual({ company: 'Intel', status: 'rate-limited', found: 0, error: '请求太多' });
  });
});

describe('清单', () => {
  it('只列 14 天内的，新发布的在前，写发布了几天', () => {
    const data: RadarData = { ...emptyRadar(), jobs: [job('a', 'Intel', '2026-11-25'), job('b', 'NVIDIA', '2026-12-09'), job('c', 'NVIDIA', '2026-11-26'), job('d', 'Intel', '2026-12-10')] };
    expect(radarList(data, '2026-12-10').map(row => [row.job.id, row.daysAgo])).toEqual([['Intel:d', 0], ['NVIDIA:b', 1], ['NVIDIA:c', 14]]);
  });

  it('发布时间读不懂的也列出来，放最后，写「发布时间不明」', () => {
    const data: RadarData = { ...emptyRadar(), jobs: [job('x', 'Intel', null), job('b', 'NVIDIA', '2026-12-09')] };
    const rows = radarList(data, '2026-12-10');
    expect(rows.map(row => [row.job.id, row.daysAgo])).toEqual([['NVIDIA:b', 1], ['Intel:x', null]]);
    expect(rows.map(row => postedText(row.daysAgo))).toEqual(['1 天前发布', '发布时间不明']);
    expect(postedText(0)).toBe('今天发布');
  });

  it('城市写成中文', () => {
    expect(cityText('China, Shanghai')).toBe('上海');
    expect(cityText('PRC, Beijing')).toBe('北京');
    expect(cityText('China, Remote')).toBe('远程');
    expect(cityText('Virtual China')).toBe('远程');
    expect(cityText('2 Locations')).toBe('2 个城市');
    expect(cityText('PRC, Hainan Sheng')).toBe('海南');
    expect(cityText('PRC, Xiamen')).toBe('Xiamen');
    // Apple 写中文，多地用「 / 」隔开（任务单 08）
    expect(cityText('上海都会区')).toBe('上海');
    expect(cityText('中国内地')).toBe('中国内地');
    expect(cityText('上海 / 深圳都会区')).toBe('上海、深圳');
  });
});

describe('分两段、分页', () => {
  // 25 个岗位：3 个今天第一次见到，22 个以前见过；发布日期 0..24 天前不全在 14 天内，所以用 2026-12-01..10 循环
  const day = (n: number) => `2026-12-${String(10 - (n % 10)).padStart(2, '0')}`;
  const jobs = Array.from({ length: 25 }, (_, i) => job(`j${String(i).padStart(2, '0')}`, i % 2 ? 'Intel' : 'NVIDIA', day(i)));
  const seen = Object.fromEntries(jobs.map((j, i) => [j.id, i < 3 ? '2026-12-10' : '2026-12-08']));
  // 任务单 09 起只显示判断通过的：都给通过、同样的分，看分段和翻页
  const passed = (score: number): RadarScore => ({ dimensions: MATCH_DIMENSIONS.map(dimension => ({ dimension, score })), aiRelated: true, newGradOk: true, category: 'tech', reason: '虚构', summary: '虚构', scoredAt: 'x' });
  const scores = Object.fromEntries(jobs.map(j => [j.id, passed(70)]));
  const data: RadarData = { seen, jobs, scores };

  it('第 1 页：今天新出现在前，两段标题带各自的总数，一页 20 个', () => {
    const view = radarPageView(data, '2026-12-10', 1);
    expect(view).toMatchObject({ page: 1, pageCount: 2, total: 25 });
    expect(view.sections.map(s => [s.label, s.total, s.rows.length])).toEqual([['今天新出现', 3, 3], ['更早（14 天内发布的）', 22, 17]]);
    expect(view.sections[0]!.rows.map(r => r.job.id)).toEqual(['NVIDIA:j00', 'Intel:j01', 'NVIDIA:j02']);
  });

  it('第 2 页只剩「更早」那一段的后 5 个；总分一样时按发布时间从新到旧', () => {
    const view = radarPageView(data, '2026-12-10', 2);
    expect(view.sections.map(s => [s.key, s.total, s.rows.length])).toEqual([['earlier', 22, 5]]);
    const all = [...radarPageView(data, '2026-12-10', 1).sections[1]!.rows, ...view.sections[0]!.rows].map(r => r.daysAgo!);
    expect(all).toEqual([...all].sort((a, b) => a - b));
  });

  it('页码超出范围时收回到最后一页；没有岗位时 1 页、没有段', () => {
    expect(radarPageView(data, '2026-12-10', 9).page).toBe(2);
    expect(radarPageView(data, '2026-12-10', 0).page).toBe(1);
    expect(radarPageView(emptyRadar(), '2026-12-10', 1)).toEqual({ sections: [], rows: [], page: 1, pageCount: 1, total: 0, hiddenToday: 0, unscored: 0, counts: { all: 0, tech: 0, product: 0, other: 0 }, dismissed: 0 });
  });
});

// ---------- 任务单 10：按类别筛、不感兴趣、快满 14 天、今天新出现的个数、顶部说明 ----------

/** 「新岗位」页「今天新出现 · N 个」的 N */
const todayCount = (data: RadarData, today: string) => radarPageView(data, today, 1).sections.find(s => s.key === 'today')?.total ?? 0;

const TODAY = '2026-12-10';
const scoreOf = (category: RadarCategory, score = 70, pass = true): RadarScore => ({ dimensions: MATCH_DIMENSIONS.map(dimension => ({ dimension, score })), aiRelated: pass, newGradOk: true, category, reason: '虚构', summary: '虚构', scoredAt: 'x' });
/** 今天新出现：t1、p1；以前见过：t2、o1；没通过：no（今天新出现） */
const mixed = (): RadarData => ({
  jobs: [job('t1', 'NVIDIA', '2026-12-09'), job('p1', 'Intel', '2026-12-09'), job('t2', 'NVIDIA', '2026-12-05'), job('o1', 'Intel', '2026-12-04'), job('no', 'Intel', '2026-12-09')],
  seen: { 'NVIDIA:t1': TODAY, 'Intel:p1': TODAY, 'NVIDIA:t2': '2026-12-06', 'Intel:o1': '2026-12-06', 'Intel:no': TODAY },
  scores: { 'NVIDIA:t1': scoreOf('tech', 80), 'Intel:p1': scoreOf('product', 70), 'NVIDIA:t2': scoreOf('tech', 60), 'Intel:o1': scoreOf('other', 90), 'Intel:no': scoreOf('tech', 10, false) },
  lastCheck: { at: new Date(2026, 11, 10, 9, 12).toISOString(), companies: [{ company: 'NVIDIA', status: 'ok', found: 2 }, { company: 'Intel', status: 'ok', found: 3 }] },
});
const idsOf = (data: RadarData, filter?: 'all' | RadarCategory) => radarPageView(data, TODAY, 1, { filter }).sections.flatMap(s => s.rows.map(r => r.job.id));
const collected = (url: string): Job => ({ id: 'x', company: 'c', role: 'r', lang: 'en', jd: { id: sourceId.jd('x'), kind: 'jd', lang: 'en', text: '虚构', url }, interviewNotes: [], stage: 'collected', createdAt: '2026-12-10T00:00:00Z' });

describe('按类别筛', () => {
  it('个数只数显示出来的；筛了只换着看，段落个数跟着变，数据没动；切回全部都在', () => {
    const data = mixed();
    const before = structuredClone(data);
    expect(radarPageView(data, TODAY, 1).counts).toEqual({ all: 4, tech: 2, product: 1, other: 1 });
    expect(idsOf(data, 'tech')).toEqual(['NVIDIA:t1', 'NVIDIA:t2']);
    expect(radarPageView(data, TODAY, 1, { filter: 'tech' })).toMatchObject({ total: 2, counts: { all: 4, tech: 2, product: 1, other: 1 } });
    expect(radarPageView(data, TODAY, 1, { filter: 'other' }).sections.map(s => [s.key, s.total])).toEqual([['earlier', 1]]);
    expect(idsOf(data, 'all')).toEqual(['NVIDIA:t1', 'Intel:p1', 'Intel:o1', 'NVIDIA:t2']);
    expect(data).toEqual(before);
  });
});

describe('不感兴趣', () => {
  it('从清单和个数里去掉；重新查到同一个岗位也不再出现、不算今天新的', () => {
    const data: RadarData = { ...mixed(), dismissed: ['NVIDIA:t1'] };
    expect(idsOf(data)).toEqual(['Intel:p1', 'Intel:o1', 'NVIDIA:t2']);
    expect(radarPageView(data, TODAY, 1)).toMatchObject({ counts: { all: 3, tech: 1, product: 1, other: 1 }, dismissed: 1 });
    const again = applyCheck(data, [ok('NVIDIA', [job('t1', 'NVIDIA', '2026-12-09'), job('t2', 'NVIDIA', '2026-12-05')])], '2026-12-10T12:00:00.000Z', TODAY);
    expect(again.dismissed).toEqual(['NVIDIA:t1']);
    expect(idsOf(again)).not.toContain('NVIDIA:t1');
    expect(todayCount(again, TODAY)).toBe(1);
  });

  it('岗位下架、过了 14 天从本机删掉以后，「不感兴趣」的记录还在，再出现也不显示', () => {
    const data: RadarData = { ...mixed(), dismissed: ['NVIDIA:t1'] };
    const gone = applyCheck(data, [ok('NVIDIA', [])], '2026-12-10T12:00:00.000Z', TODAY);
    const back = applyCheck(gone, [ok('NVIDIA', [job('t1', 'NVIDIA', '2026-12-10')])], '2026-12-11T12:00:00.000Z', '2026-12-11');
    expect(radarList(back, '2026-12-11').map(r => r.job.id)).not.toContain('NVIDIA:t1');
  });
});

describe('快满 14 天', () => {
  it('第 14 天还显示、标「明天起不再显示」；第 15 天不显示；13 天和时间不明的不标', () => {
    expect([13, 14, null].map(expiresTomorrow)).toEqual([false, true, false]);
    const data: RadarData = { ...emptyRadar(), jobs: [job('a', 'NVIDIA', '2026-11-26')] };
    expect(radarList(data, '2026-12-10')).toHaveLength(1);
    expect(radarList(data, '2026-12-11')).toHaveLength(0);
  });
});

describe('收没收过、今天新出现的个数', () => {
  it('按原帖网址认收没收过，不管 # 和 ? 后面的', () => {
    const radarJob = job('t1', 'NVIDIA', '2026-12-09');
    expect(collectedFrom(radarJob, [collected('https://example.com/t1?source=abc#top')])?.id).toBe('x');
    expect(collectedFrom(radarJob, [collected('https://example.com/t10')])).toBeUndefined();
  });

  it('只数今天新出现、通过的，和「新岗位」页「今天新出现」是同一个数；不感兴趣的、没通过的不数；昨天的不数；从没查过是 0', () => {
    expect(todayCount(mixed(), TODAY)).toBe(2);
    expect(todayCount({ ...mixed(), dismissed: ['NVIDIA:t1', 'Intel:p1'] }, TODAY)).toBe(0);
    expect(todayCount(mixed(), '2026-12-11')).toBe(0);
    expect(todayCount(emptyRadar(), TODAY)).toBe(0);
  });
});

describe('顶部说明', () => {
  const none: RadarData = { ...mixed(), seen: {}, };
  it('还没查过 / 今天还没查 / 今天有新的 / 还没打完分 / 今天没有新的', () => {
    expect(todayStatus(emptyRadar(), TODAY)).toEqual({ kind: 'never' });
    expect(todayStatus(mixed(), '2026-12-11')).toEqual({ kind: 'not-today' });
    expect(todayStatus(mixed(), TODAY)).toEqual({ kind: 'new', count: 2 });
    const { scores: _scores, ...unscored } = mixed();
    expect(todayStatus(unscored, TODAY)).toEqual({ kind: 'pending' });
    expect(todayStatus(none, TODAY)).toEqual({ kind: 'none' });
  });
  it('今天有新出现的、但没通过或点了不感兴趣：不说「今天没有新的」', () => {
    expect(todayStatus({ ...mixed(), dismissed: ['NVIDIA:t1', 'Intel:p1'] }, TODAY)).toEqual({ kind: 'nothing-to-see' });
  });
  it('有公司没拉到、又没有新的：不敢说「今天没有新的」', () => {
    const data: RadarData = { ...none, lastCheck: { at: none.lastCheck!.at, companies: [{ company: 'NVIDIA', status: 'failed', found: 0, error: 'x' }] } };
    expect(todayStatus(data, TODAY)).toEqual({ kind: 'unknown' });
  });
  it('有公司没翻完 14 天、又没有新的：也不敢说「今天没有新的」', () => {
    const data: RadarData = { ...none, lastCheck: { at: none.lastCheck!.at, companies: [{ company: 'NVIDIA', status: 'ok', found: 9, error: '只查到一部分' }] } };
    expect(todayStatus(data, TODAY)).toEqual({ kind: 'unknown' });
  });
  it('全文只有空列表的「-」算没拉到；补到正文以后，空着时打的分数删掉重打', () => {
    const id = 'NVIDIA:t1';
    const data: RadarData = { ...mixed(), details: { [id]: '-' } };
    expect(hasDetail(data, id)).toBe(false);
    expect(data.scores?.[id]).toBeDefined();
    const after = withDetail(data, id, '虚构正文');
    expect(after.scores?.[id]).toBeUndefined();
    expect(withDetail({ ...data, details: { [id]: '旧正文' } }, id, '新正文').scores?.[id]).toBeDefined();
  });
});
