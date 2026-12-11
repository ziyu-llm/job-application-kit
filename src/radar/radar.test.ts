import { describe, expect, it } from 'vitest';
import { emptyRadar, type RadarData, type RadarJob } from '../contracts';
import { applyCheck, cityText, postedText, radarList } from './radar';
import type { SiteResult } from './workday';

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
    expect(rows.map(row => postedText(row.daysAgo))).toEqual(['1 天前', '发布时间不明']);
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
  });
});
