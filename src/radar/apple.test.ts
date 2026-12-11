import { describe, expect, it } from 'vitest';
import { APPLE_SITE, parseAppleDetail, parseAppleSearch } from './apple';
import { checkRadar, type RadarDeps } from './check';
import { isManagement } from './rules';
import { APPLE_TOTAL, applePages, appleSearchHtml } from '../../tests/fixtures/radar/apple';

/** 假的 fetch：按网址里的 page=N 回第 N 页 */
function fakeApple(opts: { status?: (page: number) => number; html?: (page: number) => string } = {}) {
  const sent: string[] = [];
  const waits: number[] = [];
  const deps: RadarDeps = {
    today: '2026-12-10',
    wait: async ms => { waits.push(ms); },
    fetch: async input => {
      const url = String(input);
      sent.push(url);
      const page = Number(new URL(url).searchParams.get('page'));
      const status = opts.status?.(page) ?? 200;
      if (status !== 200) return new Response('', { status });
      return new Response(opts.html?.(page) ?? appleSearchHtml(applePages[page - 1] ?? [], APPLE_TOTAL), { headers: { 'Content-Type': 'text/html' } });
    },
  };
  return { deps, sent, waits };
}

describe('Apple 招聘页（用虚构的同格式网页，不真请求）', () => {
  it('按最新发布排，翻到 14 天前就停：第 2 页已经有 15 天前的，第 3 页不请求；每两页之间隔几秒', async () => {
    const { deps, sent, waits } = fakeApple();
    const [apple] = await checkRadar([APPLE_SITE], deps);
    expect(apple!.status).toBe('ok');
    expect(sent).toEqual([
      'https://jobs.apple.com/zh-cn/search?location=china-CHNC&sort=newest&page=1',
      'https://jobs.apple.com/zh-cn/search?location=china-CHNC&sort=newest&page=2',
    ]);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThanOrEqual(3000);
    expect(apple!.dropped.old).toBe(2);
  });

  it('删掉学生岗（团队代码 STDNT）和标题带 Intern 的、零售店「CN-高级经理」「CN-经理」「Store Leader」；「产品经理」「项目经理」留下', async () => {
    const { deps } = fakeApple();
    const [apple] = await checkRadar([APPLE_SITE], deps);
    expect(apple!.jobs.map(job => job.title)).toEqual([
      'Machine Learning Engineer, Fixture Platform', '产品经理 - 虚构应用', '项目经理（虚构供应链）', 'Software Engineer, Fixture Data', 'Senior Product Manager, Fixture Store',
    ]);
    expect(apple!.dropped).toMatchObject({ intern: 2, management: 3, old: 2, outside: 0 });
  });

  it('岗位 id、发布日期（换成本机日期）、地点、原帖网址；详情页地址就是原帖网址（列表摘要没有任职要求，要另外拉）', async () => {
    const { deps } = fakeApple();
    const [apple] = await checkRadar([APPLE_SITE], deps);
    const first = applePages[0]![0]!;
    const url = `https://jobs.apple.com/zh-cn/details/${first.positionId}/${first.transformedPostingTitle}`;
    expect(apple!.jobs[0]).toEqual({
      id: `Apple:${first.positionId}`, company: 'Apple', title: first.postingTitle, location: '上海', postedOn: '2026-12-10', url, detailUrl: url,
    });
    expect(apple!.jobs.at(-1)!.postedOn).toBe('2026-11-26');
  });

  it('网页里找不到那段 JSON（改版了）：这家记成没拉到，原因写「格式变了」', async () => {
    const { deps } = fakeApple({ html: () => '<html><body>改版后的网页</body></html>' });
    const [apple] = await checkRadar([APPLE_SITE], deps);
    expect(apple).toMatchObject({ status: 'failed', jobs: [] });
    expect(apple!.error).toContain('格式变了');
    expect(() => parseAppleSearch('<script>window.__staticRouterHydrationData = JSON.parse("{\\"loaderData\\":{}}");</script>')).toThrow('格式变了');
  });

  it('遇到 429：Apple 立刻停，不重试', async () => {
    const { deps, sent } = fakeApple({ status: page => (page === 2 ? 429 : 200) });
    const [apple] = await checkRadar([APPLE_SITE], deps);
    expect(sent).toHaveLength(2);
    expect(apple).toMatchObject({ status: 'rate-limited', jobs: [] });
  });
});

describe('Apple 详情页', () => {
  it('改版了（找不到那段 JSON，或没有职责和要求）：抛「格式变了」', () => {
    expect(() => parseAppleDetail('<html></html>')).toThrow('格式变了');
    expect(() => parseAppleDetail('<script>window.__staticRouterHydrationData = JSON.parse("{\\"loaderData\\":{\\"jobDetails\\":{\\"jobsData\\":{}}}}");</script>')).toThrow('格式变了');
  });
});

describe('管理层规则', () => {
  it('「CN-高级经理」「CN-经理」算管理层；「产品经理」「项目经理」「高级产品经理」不算', () => {
    for (const title of ['CN-高级经理', 'CN-经理', '经理', 'CN-Store Leader', 'Senior Director, Fixture', 'Head of Fixture', '虚构业务总监', '虚构团队负责人']) expect(isManagement(title), title).toBe(true);
    for (const title of ['产品经理', '项目经理', '高级产品经理', 'AI 产品经理（虚构）', 'Product Manager - Fixture', 'Engineering Program Manager', 'Developer Relations Manager', 'CN-Specialist 专家']) expect(isManagement(title), title).toBe(false);
  });
});
