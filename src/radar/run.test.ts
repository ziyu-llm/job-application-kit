import { describe, expect, it } from 'vitest';
import { emptyRadar, makeBackup, parseBackup, type RadarData } from '../contracts';
import { htmlToText, type RadarDeps } from './check';
import { detailTodo, missingDetails, pruneRadar, radarList } from './radar';
import { runRadar } from './run';
import { scoreTodo } from './score';
import { intelLike, nvidiaLike } from '../../tests/fixtures/radar/workday';
import { APPLE_TOTAL, appleDetailHtml, applePages, appleSearchHtml } from '../../tests/fixtures/radar/apple';

type Fake = typeof nvidiaLike;
const workdays: Record<string, Fake> = { 'nvidia.wd5.myworkdayjobs.com': nvidiaLike, 'intel.wd1.myworkdayjobs.com': intelLike as unknown as Fake };

/**
 * 假的三家招聘网站：Workday 列表（POST …/jobs）、Workday 岗位全文（GET …/job/…）、Apple 搜索页和岗位详情页。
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
      if (host === 'jobs.apple.com' && url.includes('/details/')) {
        const result = applePages.flat().find(r => url.includes(`/details/${r.positionId}/`));
        return result ? new Response(appleDetailHtml(result)) : new Response('', { status: 404 });
      }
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
  /** list / detail 是 Workday 的列表 / 全文；apple 是 Apple 搜索页，apple-detail 是 Apple 详情页 */
  const count = (kind: 'list' | 'detail' | 'apple' | 'apple-detail', host?: string) => sent.filter(url => (kind === 'apple' ? url.includes('apple.com/zh-cn/search')
    : kind === 'apple-detail' ? url.includes('apple.com/zh-cn/details/')
    : !url.includes('apple.com') && (kind === 'list') === url.endsWith('/jobs') && (!host || url.includes(host)))).length;
  return { deps, sent, count };
}

const saver = () => {
  const saves: RadarData[] = [];
  return { saves, save: async (data: RadarData) => { saves.push(data); } };
};
const now = () => '2026-12-10T08:00:00.000Z';

describe('拉岗位描述全文', () => {
  it('只给通过规则、14 天内的岗位拉，每个请求一次详情接口（Apple 是详情页）', async () => {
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
    // Apple：过了规则的 5 个（实习、零售店经理、超过 14 天的不拉），每个请求一次详情页
    const appleJobs = listed.filter(job => job.company === 'Apple');
    expect(appleJobs).toHaveLength(5);
    expect(sent.filter(url => url.includes('/details/')).sort()).toEqual(appleJobs.map(job => job.detailUrl).sort());
    for (const job of listed) expect(data.details?.[job.id], job.title).toBeTruthy();
    expect(data.details?.[workdayJobs[0]!.id]).toMatch(/^虚构全文：\S+\n\n- 要做的事 & 要求$/);
    expect(Object.keys(data.details ?? {})).toHaveLength(listed.length);
    // 查完列表存一次，之后每拉到一个全文存一次（页面中途关掉也不白拉）
    expect(saves).toHaveLength(1 + 6 + 5);
    expect(saves[0]!.details).toEqual({});
  });

  it('拉过的不重复拉：第二次只请求列表，不再请求详情', async () => {
    const first = fakeSites();
    const data = await runRadar(emptyRadar(), first.deps, saver().save, { now });
    const second = fakeSites();
    await runRadar(data, second.deps, saver().save, { now });
    expect(second.count('detail')).toBe(0);
    expect(first.count('apple-detail')).toBe(5);
    expect(second.count('apple-detail')).toBe(0);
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

  it('Apple 详情页存成纯文字：岗位简介、职责、最低要求、加分项都在（09 判断应届能不能投要用任职要求）', async () => {
    const data = await runRadar(emptyRadar(), fakeSites().deps, saver().save, { now });
    const first = applePages[0]![0]!;
    const text = data.details?.[`Apple:${first.positionId}`] ?? '';
    expect(text).toContain(first.jobSummary);
    expect(text).toContain('职责\n虚构职责：搭建');
    expect(text).toContain('最低要求\n虚构最低要求：计算机或相关专业本科及以上\n熟悉一门编程语言');
    expect(text).toContain('加分项\n虚构加分项：做过机器学习相关的项目');
    expect(text).not.toContain('<');
  });

  it('拉 Apple 详情页遇到 429：Apple 剩下的不拉、今天不再请求，不重试；别家照常', async () => {
    let appleDetails = 0;
    const { deps, sent } = fakeSites('2026-12-10', url => (url.includes('/details/') && ++appleDetails === 2 ? 429 : 200));
    const data = await runRadar(emptyRadar(), deps, saver().save, { now });
    expect(sent.filter(url => url.includes('/details/'))).toHaveLength(2);
    expect(data.blocked).toEqual({ Apple: '2026-12-10' });
    expect(missingDetails(data, '2026-12-10')).toEqual({ Apple: 4 });
    expect(sent.filter(url => url.includes('/job/'))).toHaveLength(6);
    const again = fakeSites('2026-12-10');
    await runRadar(data, again.deps, saver().save, { now });
    expect(again.sent.filter(url => url.includes('apple.com'))).toEqual([]);
  });

  it('列表请求遇到 429：这一家今天不查了，其余两家照常（包括拉全文）', async () => {
    const { deps, sent } = fakeSites('2026-12-10', url => (url.includes('intel') ? 429 : 200));
    const data = await runRadar(emptyRadar(), deps, saver().save, { now });
    expect(sent.filter(url => url.includes('intel'))).toHaveLength(1);
    expect(data.blocked).toEqual({ Intel: '2026-12-10' });
    expect(sent.filter(url => url.includes('nvidia') && url.includes('/job/'))).toHaveLength(4);
    expect(data.lastCheck!.companies.map(c => [c.company, c.status])).toEqual([['NVIDIA', 'ok'], ['Intel', 'rate-limited'], ['Apple', 'ok']]);
  });

  it('列表遇到 429 马上存，不等别家查完：中途关掉页面，当天也不会再请求它', async () => {
    const { deps } = fakeSites('2026-12-10', url => (url.includes('apple') ? 429 : 200));
    const { save, saves } = saver();
    await runRadar({ ...emptyRadar(), jobs: [] }, deps, save, { now });
    expect(saves[0]!.lastCheck).toBeUndefined();
    expect(saves[0]!.blocked).toEqual({ Apple: '2026-12-10' });
  });

  it('翻页时两页有同一个岗位：只留一条，导出的备份能导回来', async () => {
    const { deps } = fakeSites();
    const overlap: RadarDeps = { ...deps, fetch: async (input, init) => {
      const url = String(input);
      if (!url.includes('nvidia') || !url.endsWith('/jobs')) return deps.fetch(input, init);
      const body = JSON.parse(String(init?.body));
      // 第 2 页开头多出第 1 页的最后一条
      const reply = await (await deps.fetch(input, init)).json();
      return Response.json(body.offset === 20 ? { ...reply, jobPostings: [nvidiaLike.pages[0]![0], ...reply.jobPostings] } : reply);
    } };
    const data = await runRadar(emptyRadar(), overlap, saver().save, { now });
    expect(new Set(data.jobs.map(job => job.id)).size).toBe(data.jobs.length);
    const backup = JSON.stringify(makeBackup({ profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] }, packs: [], settings: { apiKey: null }, radar: data }));
    expect(parseBackup(backup).ok).toBe(true);
    // 以前已经存下重复的，存的时候去掉
    expect(pruneRadar({ ...data, jobs: [...data.jobs, ...data.jobs] }, '2026-12-10').jobs).toHaveLength(data.jobs.length);
  });

  it('全文去掉标签后没有字：算没拉到，不打分，下次再拉；已经存成空的也一样', async () => {
    const { deps } = fakeSites();
    const blank: RadarDeps = { ...deps, fetch: async (input, init) => (String(input).includes('/job/') ? Response.json({ jobPostingInfo: { jobDescription: '<p><br></p>' } }) : deps.fetch(input, init)) };
    const data = await runRadar(emptyRadar(), blank, saver().save, { now });
    expect(detailTodo(data, '2026-12-10')).toHaveLength(6);
    const id = detailTodo(data, '2026-12-10')[0]!.id;
    const stored = { ...data, details: { ...data.details, [id]: ' ' } };
    expect(detailTodo(stored, '2026-12-10').map(job => job.id)).toContain(id);
    expect(scoreTodo(stored, '2026-12-10').map(job => job.id)).not.toContain(id);
  });

  it('全文地址不是这家招聘网站的（改过的备份）：不请求', async () => {
    const { deps, sent } = fakeSites('2026-12-10', url => (url.endsWith('/jobs') || url.includes('search') ? 503 : 200));
    const job = (company: string, detailUrl: string) => ({ id: `${company}:x`, company, title: 'Fixture', location: 'PRC, Shanghai', postedOn: '2026-12-09', url: 'https://example.com/x', detailUrl });
    for (const bad of [job('Intel', 'https://evil.example.com/a'), job('Intel', 'https://intel.wd1.myworkdayjobs.com@evil.example.com/wday/cxs/intel/External/'), job('Intel', 'https://intel.wd1.myworkdayjobs.com/wday/cxs/intel/External/../../../../x'), job('Apple', 'http://jobs.apple.com/zh-cn/details/1')]) {
      await runRadar({ ...emptyRadar(), jobs: [bad] }, deps, saver().save, { now });
    }
    expect(sent.filter(url => !url.endsWith('/jobs') && !url.includes('/search'))).toEqual([]);
  });

  it('翻到页数上限还没翻完 14 天：说明只查到一部分，上次查到、这次没翻到的岗位和分数都留着', async () => {
    const posting = (n: number) => ({ title: `Fixture ${n}`, externalPath: `/job/x/f_${n}`, locationsText: 'China, Shanghai', postedOn: 'Posted Today', bulletFields: [`JR${n}`] });
    const { deps } = fakeSites();
    const many: RadarDeps = { ...deps, fetch: async (input, init) => {
      const url = String(input);
      if (!url.includes('nvidia') || !url.endsWith('/jobs')) return deps.fetch(input, init);
      const body = JSON.parse(String(init?.body));
      if (!Object.keys(body.appliedFacets).length) return deps.fetch(input, init);
      return Response.json({ total: 500, jobPostings: Array.from({ length: 20 }, (_, i) => posting(body.offset + i)), facets: [] });
    } };
    const old = { id: 'NVIDIA:old', company: 'NVIDIA', title: 'Old', location: 'China, Shanghai', postedOn: '2026-12-01', url: 'https://example.com/old' };
    const data = await runRadar({ ...emptyRadar(), jobs: [old], details: { 'NVIDIA:old': '全文' } }, many, saver().save, { now });
    expect(data.jobs.filter(job => job.company === 'NVIDIA')).toHaveLength(121);
    expect(data.details!['NVIDIA:old']).toBe('全文');
    expect(data.lastCheck!.companies[0]).toMatchObject({ company: 'NVIDIA', status: 'ok', error: expect.stringContaining('最新的一部分') });
    expect(data.lastCheck!.companies[1]!.error).toBeUndefined();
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

describe('两队同时拉（任务单 16）', () => {
  /** 假时钟：wait 到点才放行；记下每个请求的时刻 */
  async function timed(appleDown = false) {
    const { deps } = fakeSites();
    let clock = 0;
    const timers: { at: number; go: () => void }[] = [];
    const log: { at: number; host: string }[] = [];
    let over = false;
    const work = runRadar(emptyRadar(), {
      ...deps,
      wait: ms => new Promise(go => { timers.push({ at: clock + ms, go }); }),
      fetch: async (input, init) => {
        const host = new URL(String(input)).host;
        log.push({ at: clock, host });
        return appleDown && host.includes('apple') ? new Response('', { status: 429 }) : deps.fetch(input, init);
      },
    }, async () => {}, { now }).finally(() => { over = true; });
    while (!over) {
      await new Promise(ok => setTimeout(ok, 0));
      timers.sort((a, b) => a.at - b.at);
      const next = timers.shift();
      if (next) { clock = next.at; next.go(); }
    }
    const data = await work;
    const at = (apple: boolean) => log.filter(one => one.host.includes('apple') === apple).map(one => one.at);
    return { data, apple: at(true), workday: at(false) };
  }
  const gaps = (times: number[]) => times.slice(1).map((t, i) => t - times[i]!);

  it('Apple 和另外两家同时拉；同一队里每两个请求仍然至少隔 4 秒（NVIDIA 和 Intel 算一队）', async () => {
    const { data, apple, workday } = await timed();
    expect(Math.min(...gaps(apple))).toBeGreaterThanOrEqual(4000);
    expect(Math.min(...gaps(workday))).toBeGreaterThanOrEqual(4000);
    expect(apple[0]).toBe(0);
    expect(workday[0]).toBe(0);
    // 总时间是长的那一队的，不是两队加起来
    const requests = apple.length + workday.length;
    expect(Math.max(...apple, ...workday)).toBeLessThan((requests - 1) * 4000);
    // 同时存也不丢：11 个岗位的全文都在，公司顺序不变
    expect(Object.keys(data.details ?? {})).toHaveLength(11);
    expect(data.lastCheck!.companies.map(c => c.company)).toEqual(['NVIDIA', 'Intel', 'Apple']);
  });

  it('Apple 说请求太多：另一队照常', async () => {
    const { data, apple } = await timed(true);
    expect(apple).toHaveLength(1);
    expect(Object.keys(data.details ?? {})).toHaveLength(6);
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
