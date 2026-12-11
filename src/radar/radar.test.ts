import { describe, expect, it } from 'vitest';
import { emptyRadar, MATCH_DIMENSIONS, type RadarData, type RadarJob, type RadarScore } from '../contracts';
import { applyCheck, cityText, postedText, radarList, radarPageView } from './radar';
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
    expect(radarPageView(emptyRadar(), '2026-12-10', 1)).toEqual({ sections: [], page: 1, pageCount: 1, total: 0, hiddenToday: 0, unscored: 0 });
  });
});
