import { describe, expect, it } from 'vitest';
import { emptyRadar, type RadarData } from '../contracts';
import { htmlToText, type RadarDeps } from './check';
import { detailTodo, missingDetails, pruneRadar, radarList } from './radar';
import { runRadar } from './run';
import { intelLike, nvidiaLike } from '../../tests/fixtures/radar/workday';
import { APPLE_TOTAL, applePages, appleSearchHtml } from '../../tests/fixtures/radar/apple';

type Fake = typeof nvidiaLike;
const workdays: Record<string, Fake> = { 'nvidia.wd5.myworkdayjobs.com': nvidiaLike, 'intel.wd1.myworkdayjobs.com': intelLike as unknown as Fake };

/**
 * 假的三家招聘网站：Workday 列表（POST …/jobs）、Workday 岗位全文（GET …/job/…）、Apple 搜索页。
 * status(url, 第几个请求) 可以让某个请求回 429 / 500。
 */
function fakeSites(today = '2026-12-10', status?: (url: string, index: number) => number) {
  const sent: string[] = [];
  const deps: RadarDeps = {
    today,
    wait: async () => {},
    fetch: async (input, init) => {
      const url = String(input);
      sent.push(url);
      const code = status?.(url, sent.length - 1) ?? 200;
      if (code !== 200) return new Response('', { status: code });
      const host = new URL(url).host;
      if (host === 'jobs.apple.com') return new Response(appleSearchHtml(applePages[Number(new URL(url).searchParams.get('page')) - 1] ?? [], APPLE_TOTAL));
      const fake = workdays[host]!;
      if (url.endsWith('/jobs')) {
        const body = JSON.parse(String(init?.body));
        if (!Object.keys(body.appliedFacets).length) return Response.json(fake.discovery);
        return Response.json({ total: fake.total, jobPostings: fake.pages[body.offset / 20] ?? [], facets: [] });
      }
      const name = decodeURIComponent(url.split('/job/')[1]!.split('/')[1]!);
      return Response.json({ jobPostingInfo: { title: name, jobDescription: `<p>虚构全文：${name}</p><ul><li>要做的事 &amp; 要求</li></ul>` } });
    },
  };
  const count = (kind: 'list' | 'detail' | 'apple', host?: string) => sent.filter(url => (kind === 'apple' ? url.includes('apple.com')
    : !url.includes('apple.com') && (kind === 'list') === url.endsWith('/jobs') && (!host || url.includes(host)))).length;
  return { deps, sent, count };
}

const saver = () => {
  const saves: RadarData[] = [];
  return { saves, save: async (data: RadarData) => { saves.push(data); } };
};
const now = () => '2026-12-10T08:00:00.000Z';

describe('拉岗位描述全文', () => {
  it('只给通过规则、14 天内的岗位拉，每个请求一次详情接口；Apple 用列表里的摘要，不另外拉', async () => {
    const { deps, sent, count } = fakeSites();
    const { save, saves } = saver();
    const data = await runRadar(emptyRadar(), deps, save, { now });
    const listed = radarList(data, '2026-12-10').map(row => row.job);
    const workdayJobs = listed.filter(job => job.company !== 'Apple');
    // NVIDIA 4 个 + Intel 2 个过了规则（被删的实习、管理层、台湾、超过 14 天的都不拉）
    expect(workdayJobs).toHaveLength(6);
    const detailUrls = sent.filter(url => url.includes('/job/'));
    expect(detailUrls.sort()).toEqual(workdayJobs.map(job => job.detailUrl).sort());
    expect(count('apple')).toBe(2);
    for (const job of listed) expect(data.details?.[job.id], job.title).toBeTruthy();
    expect(data.details?.[workdayJobs[0]!.id]).toMatch(/^虚构全文：\S+\n\n- 要做的事 & 要求$/);
    expect(Object.keys(data.details ?? {})).toHaveLength(listed.length);
    // 查完列表存一次，之后每拉到一个全文存一次（页面中途关掉也不白拉）
    expect(saves).toHaveLength(1 + 6);
    expect(Object.keys(saves[0]!.details ?? {}).every(id => id.startsWith('Apple:'))).toBe(true);
  });

  it('拉过的不重复拉：第二次只请求列表，不再请求详情', async () => {
    const first = fakeSites();
    const data = await runRadar(emptyRadar(), first.deps, saver().save, { now });
    const second = fakeSites();
    await runRadar(data, second.deps, saver().save, { now });
    expect(second.count('detail')).toBe(0);
    expect(second.count('list')).toBe(first.count('list'));
  });

  it('拉全文时遇到 429：这一家剩下的不拉、今天不再请求它，别家照常；没拉到的第二天接着拉', async () => {
    // NVIDIA 第 2 个全文请求回 429
    let nvidiaDetails = 0;
    const { deps, sent } = fakeSites('2026-12-10', url => (url.includes('nvidia') && url.includes('/job/') && ++nvidiaDetails === 2 ? 429 : 200));
    const data = await runRadar(emptyRadar(), deps, saver().save, { now });
    expect(sent.filter(url => url.includes('nvidia') && url.includes('/job/'))).toHaveLength(2); // 不重试，也不接着拉
    expect(sent.filter(url => url.includes('intel') && url.includes('/job/'))).toHaveLength(2);
    expect(data.blocked).toEqual({ NVIDIA: '2026-12-10' });
    expect(missingDetails(data, '2026-12-10')).toEqual({ NVIDIA: 3 });

    // 同一天再点一次：NVIDIA 一个请求都不发（列表、全文都不发）
    const again = fakeSites('2026-12-10');
    const sameDay = await runRadar(data, again.deps, saver().save, { now });
    expect(again.sent.filter(url => url.includes('nvidia'))).toEqual([]);
    expect(sameDay.lastCheck!.companies.find(c => c.company === 'NVIDIA')).toMatchObject({ status: 'rate-limited' });
    expect(radarList(sameDay, '2026-12-10').filter(row => row.job.company === 'NVIDIA')).toHaveLength(4); // 上次的岗位还列着

    // 第二天：NVIDIA 照常查，只拉昨天没拉到的 3 个
    const next = fakeSites('2026-12-11');
    const nextDay = await runRadar(sameDay, next.deps, saver().save, { now });
    expect(next.sent.filter(url => url.includes('nvidia') && url.includes('/job/'))).toHaveLength(3);
    expect(nextDay.blocked).toEqual({});
    expect(missingDetails(nextDay, '2026-12-11')).toEqual({});
  });

  it('列表请求遇到 429：这一家今天不查了，其余两家照常（包括拉全文）', async () => {
    const { deps, sent } = fakeSites('2026-12-10', url => (url.includes('intel') ? 429 : 200));
    const data = await runRadar(emptyRadar(), deps, saver().save, { now });
    expect(sent.filter(url => url.includes('intel'))).toHaveLength(1);
    expect(data.blocked).toEqual({ Intel: '2026-12-10' });
    expect(sent.filter(url => url.includes('nvidia') && url.includes('/job/'))).toHaveLength(4);
    expect(data.lastCheck!.companies.map(c => [c.company, c.status])).toEqual([['NVIDIA', 'ok'], ['Intel', 'rate-limited'], ['Apple', 'ok']]);
  });

  it('单个岗位的全文出错（例如刚下线）：跳过它，接着拉下一个，下次再试', async () => {
    let n = 0;
    const { deps } = fakeSites('2026-12-10', url => (url.includes('/job/') && ++n === 1 ? 404 : 200));
    const data = await runRadar(emptyRadar(), deps, saver().save, { now });
    expect(Object.values(missingDetails(data, '2026-12-10')).reduce((a, b) => a + b, 0)).toBe(1);
    expect(data.blocked).toEqual({});
    expect(detailTodo(data, '2026-12-10')).toHaveLength(1);
  });

  it('过了 14 天的岗位连同全文一起删掉', async () => {
    const data = await runRadar(emptyRadar(), fakeSites().deps, saver().save, { now });
    const before = Object.keys(data.details ?? {}).length;
    // 16 天后：所有岗位都超过 14 天了
    const later = pruneRadar(data, '2026-12-26');
    expect(before).toBeGreaterThan(0);
    expect(later.jobs.filter(job => job.postedOn !== null)).toEqual([]);
    expect(later.details).toEqual({});
    // 一部分过期：只删过期那些的
    const partly = pruneRadar(data, '2026-12-20');
    expect(Object.keys(partly.details ?? {}).sort()).toEqual(partly.jobs.map(job => job.id).sort());
    expect(partly.jobs.length).toBeLessThan(data.jobs.length);
  });
});

describe('新岗位设置：只查勾着的公司', () => {
  it('取消勾选的那家一个请求也不发，清单上也不显示它以前的岗位', async () => {
    const all = await runRadar(emptyRadar(), fakeSites().deps, saver().save, { now });
    const { deps, sent } = fakeSites();
    const data = await runRadar({ ...all, off: ['Apple', 'Intel'] }, deps, saver().save, { now });
    expect(sent.every(url => url.includes('nvidia'))).toBe(true);
    expect(data.lastCheck!.companies.map(c => c.company)).toEqual(['NVIDIA']);
    expect(new Set(radarList(data, '2026-12-10').map(row => row.job.company))).toEqual(new Set(['NVIDIA']));
  });
});

describe('HTML 描述转纯文字', () => {
  it('段落、列表、换行保留，标签去掉，常见转义还原', () => {
    expect(htmlToText('<p>第一段&#39;s</p><br /><p><b>要求：</b></p><ul><li>5&#43; 年</li><li>A &amp; B</li></ul>')).toBe("第一段's\n\n要求：\n\n- 5+ 年\n- A & B");
  });
});
