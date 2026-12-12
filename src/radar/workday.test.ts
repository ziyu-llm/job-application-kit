import { describe, expect, it } from 'vitest';
import { postedDaysAgo } from './workday';

describe('发布时间换算成天数', () => {
  it('Today / Yesterday / N Days Ago / 30+ Days Ago', () => {
    expect(postedDaysAgo('Posted Today')).toBe(0);
    expect(postedDaysAgo('Posted Yesterday')).toBe(1);
    expect(postedDaysAgo('Posted 1 Day Ago')).toBe(1);
    expect(postedDaysAgo('Posted 6 Days Ago')).toBe(6);
    expect(postedDaysAgo('Posted 14 Days Ago')).toBe(14);
    expect(postedDaysAgo('Posted 30+ Days Ago')).toBe(30);
  });
  it('读不懂的写法返回 null，不猜', () => {
    expect(postedDaysAgo('Posted last week')).toBeNull();
    expect(postedDaysAgo('')).toBeNull();
  });
});

import { WORKDAY_SITES } from './workday';
import { checkRadar, type RadarDeps } from './check';
import { intelLike, nvidiaLike } from '../../tests/fixtures/radar/workday';

type Fake = typeof nvidiaLike;
interface Sent { url: string; body: { appliedFacets: Record<string, string[]>; limit: number; offset: number; searchText: string } }

/** 假的 fetch：按网址分给两家的样例；发现请求（不带筛选）回 discovery，其余按 offset 回第几页 */
function fakeWorkday(byHost: Record<string, Fake>, opts: { status?: (sent: Sent, index: number) => number } = {}) {
  const sent: Sent[] = [];
  const waits: number[] = [];
  const log: string[] = [];
  const deps: RadarDeps = {
    today: '2026-12-10',
    wait: async (ms) => { waits.push(ms); log.push(`wait ${ms}`); },
    fetch: async (input, init) => {
      const url = String(input);
      const one: Sent = { url, body: JSON.parse(String(init?.body)) };
      sent.push(one); log.push('fetch');
      const status = opts.status?.(one, sent.length - 1) ?? 200;
      if (status !== 200) return new Response('', { status });
      const fake = byHost[new URL(url).host]!;
      if (!Object.keys(one.body.appliedFacets).length) return Response.json(fake.discovery);
      return Response.json({ total: fake.total, jobPostings: fake.pages[one.body.offset / 20] ?? [], facets: [] });
    },
  };
  return { deps, sent, waits, log };
}
const hosts = { 'nvidia.wd5.myworkdayjobs.com': nvidiaLike, 'intel.wd1.myworkdayjobs.com': intelLike as unknown as Fake };

describe('查两家 Workday（用存下来的样例，不真请求）', () => {
  it('删掉实习、不在中国大陆、管理层，只留 14 天内的', async () => {
    const { deps } = fakeWorkday(hosts);
    const [nvidia, intel] = await checkRadar(WORKDAY_SITES, deps);
    expect(nvidia!.status).toBe('ok');
    expect(nvidia!.jobs.map(job => job.title)).toEqual([
      'Deep Learning Compiler Engineer', 'AI Solutions Architect - New College Grad 2027', 'LLM Inference Engineer', 'Developer Relations Manager',
    ]);
    expect(nvidia!.dropped).toEqual({ intern: 1, outside: 0, management: 2, old: 1, unreadable: 0 });
    expect(intel!.jobs.map(job => job.title)).toEqual(['AI Software Engineer', 'Substrate Quality Engineer']);
    expect(intel!.dropped).toEqual({ intern: 0, outside: 1, management: 1, old: 1, unreadable: 0 });
    expect(nvidia!.jobs[0]).toEqual({
      id: `NVIDIA:${nvidiaLike.pages[0]![0]!.bulletFields[0]}`, company: 'NVIDIA', title: 'Deep Learning Compiler Engineer',
      location: 'China, Shanghai', postedOn: '2026-12-10',
      url: `https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite${nvidiaLike.pages[0]![0]!.externalPath}`,
      detailUrl: `https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite${nvidiaLike.pages[0]![0]!.externalPath}`,
    });
    expect(nvidia!.jobs[3]!.postedOn).toBe('2026-11-26');
  });

  it('按员工类型筛：请求里不带实习、学生和 Workday 的「Management」类型（2026-12-11 产品负责人定整类删）；地区按中国大陆筛', async () => {
    const { deps, sent } = fakeWorkday(hosts);
    await checkRadar(WORKDAY_SITES, deps);
    const pages = sent.filter(one => Object.keys(one.body.appliedFacets).length);
    expect(pages[0]!.body.appliedFacets).toEqual({ locationHierarchy1: ['loc-cn'], workerSubType: ['sub-regular', 'sub-ncg', 'sub-regular-fixed'] });
    expect(pages.at(-1)!.body.appliedFacets).toEqual({ locations: ['i-sh', 'i-cd', 'i-vc'], workerSubType: ['i-regular', 'i-contract'] });
    expect(pages[0]!.body).toMatchObject({ limit: 20, offset: 0, searchText: '' });
  });

  it('翻到超过 14 天的那页就停，不再往后翻；每两次请求之间至少隔 3 秒', async () => {
    const { deps, sent, log, waits } = fakeWorkday(hosts);
    await checkRadar(WORKDAY_SITES, deps);
    // NVIDIA：发现 1 次 + 2 页（第 2 页已有 15 天前的）；Intel：发现 1 次 + 1 页（总数 5，一页就完）
    expect(sent.map(one => `${new URL(one.url).host.split('.')[0]} ${one.body.offset}`)).toEqual(['nvidia 0', 'nvidia 0', 'nvidia 20', 'intel 0', 'intel 0']);
    expect(log[0]).toBe('fetch');
    expect(log.filter(step => step === 'fetch')).toHaveLength(5);
    for (let i = 1; i < log.length; i += 2) expect(log[i]).toMatch(/^wait/);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(3000);
  });

  it('遇到 429 这一家立刻停、不重试；别家是另一个网站，照常查（任务单 08 起）', async () => {
    const { deps, sent } = fakeWorkday(hosts, { status: (_, index) => (index === 1 ? 429 : 200) });
    const [nvidia, intel] = await checkRadar(WORKDAY_SITES, deps);
    expect(sent.map(one => new URL(one.url).host.split('.')[0])).toEqual(['nvidia', 'nvidia', 'intel', 'intel']);
    expect(nvidia).toMatchObject({ status: 'rate-limited', jobs: [] });
    expect(nvidia!.error).toContain('限制了访问频率');
    expect(intel).toMatchObject({ status: 'ok' });
  });

  it('今天已经遇到过 429 的那家，这次一个请求也不发', async () => {
    const { deps, sent } = fakeWorkday(hosts);
    const [nvidia, intel] = await checkRadar(WORKDAY_SITES, deps, { blocked: { NVIDIA: '2026-12-10', Intel: '2026-12-09' } });
    expect(sent.every(one => one.url.includes('intel'))).toBe(true);
    expect(nvidia).toMatchObject({ status: 'rate-limited', jobs: [] });
    expect(nvidia!.error).toContain('明天再查');
    expect(intel!.status).toBe('ok');
  });

  it('接口出错或格式变了，记成这家没拉到，不当成「没有新岗位」', async () => {
    const { deps } = fakeWorkday(hosts, { status: one => (one.url.includes('nvidia') ? 500 : 200) });
    const [nvidia, intel] = await checkRadar(WORKDAY_SITES, deps);
    expect(nvidia!.status).toBe('failed');
    expect(nvidia!.error).toContain('500');
    expect(intel!.status).toBe('ok');
  });

  it('发布时间读不懂的岗位照样列出来（发布日期记成 null），单独记个数', async () => {
    const odd = { ...intelLike, pages: [[{ ...intelLike.pages[0]![0]!, postedOn: 'Posted last week' }]], total: 1 } as unknown as Fake;
    const { deps } = fakeWorkday({ ...hosts, 'intel.wd1.myworkdayjobs.com': odd });
    const [, intel] = await checkRadar(WORKDAY_SITES, deps);
    expect(intel!.jobs.map(job => [job.title, job.postedOn])).toEqual([['AI Software Engineer', null]]);
    expect(intel!.dropped.unreadable).toBe(1);
  });
});
