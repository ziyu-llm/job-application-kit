// @vitest-environment happy-dom
// 「新岗位」页（岗位雷达，任务单 07）：目录最上面有这一项，点「查询近 14 天发布的岗位」列出清单，查到的存进本机。
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { App } from './App';
import { readRadar, writeRadar, writeSettings } from '../../storage';
import { applyCheck, runRadar, localDay, daysBefore, withDetail, type ScoreBatch, type SiteResult } from '../../radar';
import { MATCH_DIMENSIONS, type RadarData, type RadarJob, type RadarScore, type RadarScoreResult } from '../../contracts';
import type { RadarCheck } from './useRadarRun';

let host: HTMLDivElement;
let root: Root;
const engineFactory = vi.fn();
const today = localDay();
const none = { intern: 0, outside: 0, management: 0, old: 0, unreadable: 0 };
const job = (id: string, company: string, title: string, location: string, days: number): RadarJob => ({
  id: `${company}:${id}`, company, title, location, postedOn: daysBefore(today, days), url: `https://example.com/${id}`,
});

beforeEach(async () => {
  fakeBrowser.reset();
  window.history.replaceState(null, '', '#radar');
  await writeSettings({ apiKey: 'fixture-state' });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

/** 判断通过的打分结果（任务单 09 起只显示通过的） */
const passed = (score = 70): RadarScore => ({ dimensions: MATCH_DIMENSIONS.map(dimension => ({ dimension, score })), aiRelated: true, newGradOk: true, category: 'tech', reason: '虚构理由', summary: '虚构摘要', scoredAt: 'x' });
const allPassed = (jobs: RadarJob[]) => Object.fromEntries(jobs.map(j => [j.id, passed()]));
/**
 * 假的「查一下」：把给定的各家结果并进数据、存一次（真的 runRadar 另有测试）。
 * 07、08 的这些测试看的是清单怎么列，所以查到的岗位当成已经判过、都通过（打分另有测试）。
 */
const fromResults = (results: SiteResult[]): RadarCheck => async (before, { save }) => {
  const checked = applyCheck(before, results, new Date().toISOString(), today);
  const next = { ...checked, scores: { ...checked.scores, ...allPassed(results.flatMap(r => r.jobs)) } };
  await save(next);
  return next;
};
const render = (radarCheck: Parameters<typeof App>[0]['radarCheck'], radarScore?: ScoreBatch) => act(async () => { root.render(<App engineFactory={engineFactory} radarCheck={radarCheck} radarScore={radarScore} />); });
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)!;
/** 左边清单每一行：[岗位名, 第二行「公司 · 城市 · N 天前发布」] */
const rows = () => [...host.querySelectorAll('.radar-row')].map(row => [row.querySelector('strong')!.textContent, row.querySelector('.radar-meta-line')!.textContent]);
const groups = () => [...host.querySelectorAll('.radar-group')].map(h => h.textContent);
const detail = () => host.querySelector('[aria-label="选中的岗位"]');

describe('新岗位页', () => {
  it('目录最上面是「新岗位」，在「我的投递」上面', async () => {
    await render(vi.fn());
    const labels = [...host.querySelectorAll('nav button')].map(b => b.getAttribute('aria-label'));
    expect(labels.slice(0, 2)).toEqual(['新岗位', '我的投递']);
    expect(host.querySelector('nav [aria-current=page]')?.getAttribute('aria-label')).toBe('新岗位');
    expect(host.textContent).toContain('尚未查询');
  });

  it('点「查询近 14 天发布的岗位」：列出岗位名、公司、城市、发布了几天，存进本机并记下见过的岗位', async () => {
    let finish!: (results: SiteResult[]) => void;
    const check = vi.fn<RadarCheck>((before, hooks) => {
      hooks.onProgress('正在查 NVIDIA…');
      return new Promise<SiteResult[]>(ok => { finish = ok; }).then(results => fromResults(results)(before, hooks));
    });
    await render(check);
    await act(async () => button('查询近 14 天发布的岗位').click());
    expect(button('查询中…').disabled).toBe(true);
    expect(host.querySelector('.radar-meta')?.textContent).toContain('正在查 NVIDIA…');
    await act(async () => finish([
      { company: 'NVIDIA', status: 'ok', jobs: [job('a', 'NVIDIA', 'Deep Learning Compiler Engineer', 'China, Shanghai', 3)], dropped: none },
      { company: 'Intel', status: 'ok', jobs: [job('b', 'Intel', 'AI Software Engineer', 'PRC, Beijing', 0), { ...job('c', 'Intel', 'Compiler Engineer', '2 Locations', 0), postedOn: null }], dropped: { ...none, unreadable: 1 } },
    ]));
    expect(check).toHaveBeenCalledTimes(1);
    expect(groups()).toEqual(['今天新出现 · 3 个']);
    expect(rows()).toEqual([
      ['AI Software Engineer', 'Intel·北京·今天发布'],
      ['Deep Learning Compiler Engineer', 'NVIDIA·上海·3 天前发布'],
      ['Compiler Engineer', 'Intel·2 个城市·发布时间不明'],
    ]);
    expect(host.querySelector('.radar-meta')?.textContent).toContain('今天新增 3 个');
    expect(host.querySelector('nav [aria-label="新岗位"]')?.textContent).toBe('新岗位3');
    const saved = await readRadar();
    expect(saved.jobs).toHaveLength(3);
    expect(saved.seen).toEqual({ 'NVIDIA:a': today, 'Intel:b': today, 'Intel:c': today });
  });

  it('一家没拉到时明说是哪家、为什么，不悄悄显示成没有岗位', async () => {
    const old = job('old', 'Intel', 'Compiler Engineer', 'PRC, Shanghai', 5);
    await writeRadar({ seen: {}, jobs: [old], scores: allPassed([old]) });
    await render(fromResults([
      { company: 'NVIDIA', status: 'rate-limited', jobs: [], dropped: none, error: '招聘网站说请求太多（429），今天先不查这家了，明天再查' },
      { company: 'Intel', status: 'failed', jobs: [], dropped: none, error: '招聘网站返回的格式变了' },
    ]));
    await act(async () => button('查询近 14 天发布的岗位').click());
    const alert = host.querySelector('[role=alert]')?.textContent ?? '';
    expect(alert).toContain('NVIDIA 今天查询失败：招聘网站说请求太多（429），今天先不查这家了，明天再查');
    expect(alert).toContain('Intel 今天查询失败：招聘网站返回的格式变了。当前显示上次的查询结果。');
    expect(groups()).toEqual(['更早（14 天内发布的） · 1 个']);
    expect(rows()).toEqual([['Compiler Engineer', 'Intel·上海·5 天前发布']]);
  });

  it('查过但 14 天内没有岗位时说清楚', async () => {
    await render(fromResults([
      { company: 'NVIDIA', status: 'ok', jobs: [], dropped: none }, { company: 'Intel', status: 'ok', jobs: [], dropped: none },
    ]));
    await act(async () => button('查询近 14 天发布的岗位').click());
    expect(host.textContent).toContain('14 天内没有新发布的岗位');
  });

  it('某家没拉到、清单又是空的：大字写「XX 今天没拉到」，不显示成「没有新岗位」', async () => {
    await render(fromResults([
      { company: 'NVIDIA', status: 'ok', jobs: [], dropped: none },
      { company: 'Apple', status: 'failed', jobs: [], dropped: none, error: '招聘网站返回 503' },
    ]));
    await act(async () => button('查询近 14 天发布的岗位').click());
    expect(host.querySelector('.radar-empty h2')?.textContent).toBe('Apple 今天查询失败');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Apple 今天查询失败：招聘网站返回 503');
    expect(host.textContent).not.toContain('没有新发布的岗位');
  });

  it('岗位描述还没拉全时说清楚：哪家还差几个、什么时候接着拉', async () => {
    const withDetailUrl = (j: RadarJob) => ({ ...j, detailUrl: `${j.url}/detail` });
    const data: RadarData = {
      seen: {}, jobs: [withDetailUrl(job('a', 'NVIDIA', 'Fixture A', 'China, Shanghai', 1)), withDetailUrl(job('b', 'NVIDIA', 'Fixture B', 'China, Shanghai', 1)), withDetailUrl(job('c', 'Intel', 'Fixture C', 'PRC, Beijing', 1))],
      details: { 'NVIDIA:a': '虚构全文' }, blocked: { NVIDIA: today },
      lastCheck: { at: new Date().toISOString(), companies: [{ company: 'NVIDIA', status: 'ok', found: 2 }, { company: 'Intel', status: 'ok', found: 1 }] },
    };
    await writeRadar(data);
    await render(vi.fn());
    const note = host.querySelector('.radar-alert[role=status]')?.textContent ?? '';
    expect(note).toContain('NVIDIA 有 1 个岗位的描述未获取，请明天再查询');
    expect(note).toContain('Intel 有 1 个岗位的描述未获取，下次查询时继续');
  });

  it('查的时候进度写在上方（拉全文要几分钟，不能看起来像卡住）', async () => {
    let finish!: () => void;
    await render((before, { onProgress }) => {
      onProgress('正在拉岗位描述 12 / 70（NVIDIA），还要约 4 分钟…');
      return new Promise<RadarData>(ok => { finish = () => ok(before); });
    });
    await act(async () => button('查询近 14 天发布的岗位').click());
    expect(host.querySelector('.radar-meta')?.textContent).toContain('正在拉岗位描述 12 / 70（NVIDIA），还要约 4 分钟…');
    expect(host.textContent).toContain('查询期间请勿关闭此页面');
    await act(async () => finish());
  });
});

describe('新岗位页：左右分栏、两段、翻页', () => {
  // 25 个岗位：3 个今天第一次见到，22 个以前见过（前天）
  const jobs = Array.from({ length: 25 }, (_, i) => job(`j${String(i).padStart(2, '0')}`, i % 2 ? 'Intel' : 'NVIDIA', `Fixture Role ${String(i).padStart(2, '0')}`, 'PRC, Shanghai', i % 10));
  const seen = Object.fromEntries(jobs.map((j, i) => [j.id, i < 3 ? today : daysBefore(today, 2)]));

  beforeEach(async () => {
    await writeRadar({ seen, jobs, scores: allPassed(jobs), lastCheck: { at: new Date().toISOString(), companies: [{ company: 'NVIDIA', status: 'ok', found: 13 }, { company: 'Intel', status: 'ok', found: 12 }] } });
    await render(vi.fn());
  });

  it('第 1 页：两段标题带各自总数，一页 20 个，默认选中第一个', async () => {
    expect(groups()).toEqual(['今天新出现 · 3 个', '更早（14 天内发布的） · 22 个']);
    expect(rows()).toHaveLength(20);
    expect(rows()[0]).toEqual(['Fixture Role 00', 'NVIDIA·上海·今天发布']);
    expect(host.querySelector('.radar-pager')?.textContent).toContain('第 1 / 2 页');
    expect(button('上一页').disabled).toBe(true);
    expect(host.querySelector('.radar-row[aria-current=true] strong')?.textContent).toBe('Fixture Role 00');
    expect(detail()?.querySelector('h2')?.textContent).toBe('Fixture Role 00');
    expect(detail()?.textContent).toContain('NVIDIA');
    expect(detail()?.textContent).toContain('上海·今天发布');
    expect(detail()?.querySelector('a')?.getAttribute('href')).toBe('https://example.com/j00');
  });

  it('点另一行，右边换成那个岗位', async () => {
    const third = host.querySelectorAll<HTMLButtonElement>('.radar-row')[4]!;
    const title = third.querySelector('strong')!.textContent;
    await act(async () => third.click());
    expect(third.getAttribute('aria-current')).toBe('true');
    expect(host.querySelectorAll('.radar-row[aria-current=true]')).toHaveLength(1);
    expect(detail()?.querySelector('h2')?.textContent).toBe(title);
  });

  it('边评分边看：新来的高分岗位把正在看的挤到第 2 页，右边还是它，「不感兴趣」点的也是它', async () => {
    const before = detail()?.querySelector('h2')?.textContent;
    expect(before).toBe('Fixture Role 00');
    const more = Array.from({ length: 20 }, (_, i) => job(`new${i}`, 'Intel', `New Role ${i}`, 'PRC, Shanghai', 0));
    const current = await readRadar();
    await act(async () => { await writeRadar({ ...current, jobs: [...current.jobs, ...more], seen: { ...current.seen, ...Object.fromEntries(more.map(j => [j.id, today])) },
      scores: { ...current.scores, ...Object.fromEntries(more.map(j => [j.id, { ...current.scores![jobs[0]!.id]!, dimensions: current.scores![jobs[0]!.id]!.dimensions.map(d => ({ ...d, score: 99 })) }])) } }); });
    expect(rows().map(r => r[0])).not.toContain('Fixture Role 00');
    expect(detail()?.querySelector('h2')?.textContent).toBe('Fixture Role 00');
    await act(async () => button('不感兴趣').click());
    expect((await readRadar()).dismissed).toEqual([jobs[0]!.id]);
  });

  it('下一页：只剩「更早」那段的 5 个，选中回到这一页第一个；再翻回第 1 页', async () => {
    await act(async () => button('下一页').click());
    expect(groups()).toEqual(['更早（14 天内发布的） · 22 个']);
    expect(rows()).toHaveLength(5);
    expect(host.querySelector('.radar-pager')?.textContent).toContain('第 2 / 2 页');
    expect(button('下一页').disabled).toBe(true);
    expect(detail()?.querySelector('h2')?.textContent).toBe(rows()[0]![0]);
    await act(async () => button('上一页').click());
    expect(rows()).toHaveLength(20);
  });
});

describe('新岗位打分（任务单 09，假的模型回复）', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `j${String(i).padStart(2, '0')}`);
  /** 查到 n 个岗位、都拉到了全文（假的「查一下」） */
  const checkWithDetails = (n: number): RadarCheck => async (before, { save }) => {
    const jobs = ids(n).map((id, i) => job(id, 'NVIDIA', `Fixture Role ${id}`, 'China, Shanghai', i % 10));
    const checked = applyCheck(before, [{ company: 'NVIDIA', status: 'ok', jobs, dropped: none }], new Date().toISOString(), today);
    const next = { ...checked, details: { ...checked.details, ...Object.fromEntries(jobs.map(j => [j.id, `虚构岗位描述 ${j.id}`])) } };
    await save(next);
    return next;
  };
  const result = (score: number, pass = true, category: RadarScoreResult['category'] = 'tech'): RadarScoreResult => ({ dimensions: MATCH_DIMENSIONS.map(dimension => ({ dimension, score })), aiRelated: pass, newGradOk: true, category, reason: `虚构理由 ${score}`, summary: `虚构摘要 ${score}` });
  /** 编号尾数是单数的没通过；分数 = 50 + 编号；编号除以 4 余 2 的是产品岗 */
  const scorer = () => vi.fn<ScoreBatch>(async jobs => ({ problems: {}, scores: Object.fromEntries(jobs.map(j => {
    const n = Number(j.id.slice(-2));
    return [j.id, result(50 + n, n % 2 === 0, n % 4 === 2 ? 'product' : 'tech')];
  })) }));
  const scoreNote = () => host.querySelector('.radar-score')?.textContent ?? '';
  const QUERY = '查询近 14 天发布的岗位';
  /** 界面上不出现调用次数、每 10 个一批、每天上限这些说法 */
  const page = () => host.querySelector('section[aria-label="新岗位"]')?.textContent ?? '';
  const noCallTalk = () => expect(page()).not.toMatch(/调用|每 10 个|上限|5 次/);
  const tick = () => act(async () => { await new Promise(ok => setTimeout(ok, 0)); });
  const query = async () => { await act(async () => button(QUERY).click()); await tick(); };

  it('页面上不写价钱，也不写调用次数', async () => {
    await render(vi.fn());
    expect(page()).not.toMatch(/美元|API key/);
    noCallTalk();
  });

  it('点查询就打，第一次也不弹窗；打完只列通过的，按总分从高到低，每行有总分，右边有类别', async () => {
    const score = scorer();
    await render(checkWithDetails(25), score);
    await query();
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(score).toHaveBeenCalledTimes(3);
    expect(Object.keys((await readRadar()).scores!)).toHaveLength(25);
    expect(scoreNote()).toBe('');
    // 13 个双数通过，12 个单数没通过
    expect(groups()).toEqual(['今天新出现 · 13 个']);
    const scores = [...host.querySelectorAll('.radar-row .radar-total')].map(el => Number(el.textContent));
    expect(scores).toEqual([74, 72, 70, 68, 66, 64, 62, 60, 58, 56, 54, 52, 50]);
    expect(rows()[0]![0]).toBe('Fixture Role j24');
    expect(host.querySelector('.radar-hidden')?.textContent).toBe('今天已筛除 12 个与 AI 无关或不面向应届生的岗位。');
    expect(host.querySelector('nav [aria-label="新岗位"]')?.textContent).toBe('新岗位13');
    // 右边：总分和结论档、类别、4 个维度、一句理由、岗位描述摘要
    expect(detail()?.querySelector('.radar-score-big')?.textContent).toContain('74');
    expect(detail()?.textContent).toContain('合适');
    expect(detail()?.querySelector('.radar-category')?.textContent).toBe('技术岗');
    expect(detail()?.querySelectorAll('[role=meter]')).toHaveLength(4);
    expect(detail()?.textContent).toContain('虚构理由 74');
    expect(detail()?.textContent).toContain('岗位摘要');
    expect(detail()?.textContent).toContain('虚构摘要 74');
    // j18 是产品岗
    const product = [...host.querySelectorAll<HTMLButtonElement>('.radar-row')].find(r => r.textContent?.includes('Fixture Role j18'))!;
    await act(async () => product.click());
    expect(detail()?.querySelector('.radar-category')?.textContent).toBe('产品岗');
  });

  it('一天超过 50 个也全部打完，不弹窗', async () => {
    const score = scorer();
    await render(checkWithDetails(72), score);
    await query();
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(score).toHaveBeenCalledTimes(8);
    expect(Object.keys((await readRadar()).scores!)).toHaveLength(72);
    expect(scoreNote()).toBe('');
  });

  it('边拉边打：拉到 10 个就开始打、先列出来，这时还在拉；进度两边都写', async () => {
    const score = scorer();
    let finish!: () => void;
    const check: RadarCheck = async (before, { save, onProgress }) => {
      const jobs = ids(13).map(id => job(id, 'NVIDIA', `Fixture Role ${id}`, 'China, Shanghai', 1));
      let data = applyCheck(before, [{ company: 'NVIDIA', status: 'ok', jobs, dropped: none }], new Date().toISOString(), today);
      await save(data);
      for (const [i, j] of jobs.entries()) {
        if (i === 10) { onProgress('正在拉岗位描述，已拉 10 / 13 个…'); await new Promise<void>(ok => { finish = ok; }); }
        data = withDetail(data, j.id, '虚构全文'); await save(data);
      }
      return data;
    };
    await render(check, score);
    await query(); await tick();
    expect(score).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(5);
    expect(host.querySelector('.radar-meta')?.textContent).toContain('正在拉岗位描述，已拉 10 / 13 个 · 已评分 10 个…');
    // 后面拉到的存的时候，不把打好的分盖掉
    await act(async () => finish()); await tick(); await tick();
    expect(score).toHaveBeenCalledTimes(2);
    expect(Object.keys((await readRadar()).scores!)).toHaveLength(13);
    expect(Object.keys((await readRadar()).details!)).toHaveLength(13);
    expect(button(QUERY).disabled).toBe(false);
  });

  it('查的时候切到别的页再回来：进度还在，不能再点一次', async () => {
    let finish!: () => void;
    const check = vi.fn<RadarCheck>((before, { onProgress }) => { onProgress('正在查 NVIDIA…'); return new Promise(ok => { finish = () => ok(before); }); });
    await render(check, scorer());
    await query();
    const go = (hash: string) => act(async () => { window.history.replaceState(null, '', hash); window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await go('#jobs'); await go('#radar');
    expect(host.querySelector('.radar-meta')?.textContent).toContain('正在查 NVIDIA…');
    expect(button('查询中…').disabled).toBe(true);
    await act(async () => finish()); await tick();
    expect(check).toHaveBeenCalledTimes(1);
    expect(button(QUERY).disabled).toBe(false);
  });

  it('有岗位不合格：自动再打一次；还不行就说清几个，不当成没通过；「继续评分」能重来', async () => {
    let broken = true;
    const score = vi.fn<ScoreBatch>(async jobs => {
      const bad = (id: string) => broken && id === 'NVIDIA:j03';
      return { scores: Object.fromEntries(jobs.filter(j => !bad(j.id)).map(j => [j.id, result(80)])), problems: Object.fromEntries(jobs.filter(j => bad(j.id)).map(j => [j.id, '回复里漏了这个岗位'])) };
    });
    await render(checkWithDetails(15), score);
    await query();
    expect(score).toHaveBeenCalledTimes(3);
    expect(host.querySelector('.radar-hidden')).toBeNull();
    expect(rows()).toHaveLength(14);
    expect(scoreNote()).toContain('1 个岗位待评分，其中 1 个上次评分失败');
    noCallTalk();
    broken = false;
    await act(async () => button('继续评分').click()); await tick();
    expect(rows()).toHaveLength(15);
    expect(scoreNote()).toBe('');
  });

  it('打分的调用失败（网络、key）：写出原因，岗位照样拉完存着，留着「继续评分」', async () => {
    await render(checkWithDetails(15), vi.fn<ScoreBatch>(async () => { throw new Error('无法连接 Claude'); }));
    await query();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('无法连接 Claude');
    expect(Object.keys((await readRadar()).details!)).toHaveLength(15);
    expect(scoreNote()).toContain('15 个岗位待评分');
    expect(button(QUERY).disabled).toBe(false);
  });

  it('全文还没拉到的岗位不送去打分，页面写清还有几个没拉到', async () => {
    const jobs = ids(3).map(id => ({ ...job(id, 'NVIDIA', `Fixture ${id}`, 'China, Shanghai', 1), detailUrl: `https://example.com/${id}/d` }));
    await writeRadar({ seen: {}, jobs, details: { 'NVIDIA:j00': '虚构全文' } });
    const score = scorer();
    await render(vi.fn(), score);
    await act(async () => button('继续评分').click());
    expect(score).toHaveBeenCalledTimes(1);
    expect(score.mock.calls[0]![0].map(j => j.id)).toEqual(['NVIDIA:j00']);
    expect(page()).toContain('NVIDIA 有 2 个岗位的描述未获取');
  });

  it('按钮叫「查询近 14 天发布的岗位」，界面上没有「自动查」的说法', async () => {
    await render(vi.fn());
    expect(button(QUERY)).toBeTruthy();
    expect(page()).toContain('尚未查询');
    expect(page()).not.toMatch(/现在查一下|自动查|每天/);
  });
});

describe('设置 → 新岗位设置', () => {
  const boxes = () => [...host.querySelectorAll<HTMLInputElement>('.radar-company input[type=checkbox]')];

  it('说明里用新的按钮名「查询近 14 天发布的岗位」', async () => {
    window.history.replaceState(null, '', '#radar-settings');
    await writeRadar({ seen: {}, jobs: [], off: ['NVIDIA', 'Intel', 'Apple'] });
    await render(vi.fn());
    const text = host.querySelector('section[aria-label="新岗位设置"]')?.textContent ?? '';
    expect(text).toContain('请至少选择一家公司。');
    expect(text).not.toMatch(/现在查一下|自动|每次/);
  });

  it('设置下面有「新岗位设置」，默认三家都勾着', async () => {
    window.history.replaceState(null, '', '#radar-settings');
    await render(vi.fn());
    const labels = [...host.querySelectorAll('nav button')].map(b => b.getAttribute('aria-label'));
    expect(labels.slice(labels.indexOf('API key'))).toEqual(['API key', '新岗位设置', '备份']);
    expect(host.querySelector('nav [aria-current=page]')?.getAttribute('aria-label')).toBe('新岗位设置');
    expect(host.querySelector('nav [aria-label="新岗位设置"]')?.textContent).toBe('新岗位设置查 3 家');
    expect([...host.querySelectorAll('.radar-company')].map(l => l.textContent)).toEqual(['NVIDIA', 'Intel', 'Apple']);
    expect(boxes().every(box => box.checked)).toBe(true);
  });

  it('取消勾选 Apple：存进本机；再点「查询近 14 天发布的岗位」不请求 Apple，只请求另外两家', async () => {
    window.history.replaceState(null, '', '#radar-settings');
    const sent: string[] = [];
    const check: RadarCheck = (before, { onProgress, save }) => runRadar(before, {
      today, wait: async () => {}, onProgress,
      fetch: async input => { sent.push(new URL(String(input)).host); return new Response('', { status: 500 }); },
    }, save);
    await render(check);
    await act(async () => boxes()[2]!.click());
    expect(boxes().map(box => box.checked)).toEqual([true, true, false]);
    expect((await readRadar()).off).toEqual(['Apple']);
    expect(host.querySelector('nav [aria-label="新岗位设置"]')?.textContent).toBe('新岗位设置查 2 家');

    await act(async () => window.location.hash = '#radar');
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(host.querySelector('.kicker')?.textContent).toContain('NVIDIA、Intel ·');
    await act(async () => button('查询近 14 天发布的岗位').click());
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.some(h => h.includes('apple'))).toBe(false);
    expect(new Set(sent)).toEqual(new Set(['nvidia.wd5.myworkdayjobs.com', 'intel.wd1.myworkdayjobs.com']));
    expect(host.querySelector('[role=alert]')?.textContent).toContain('NVIDIA 今天查询失败');
    expect((await readRadar()).off).toEqual(['Apple']);
  });
});
