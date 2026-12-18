// @vitest-environment happy-dom
// 「新岗位」页（任务单 10）：筛选、收进来、不感兴趣、今天后不再显示、顶部说明。模型回复都是假的，岗位是虚构的。
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { App } from './App';
import { matchFixture } from '../../../tests/fixtures/match';
import { readJobs, readRadar, writeJobs, writeProfile, writeRadar, writeSettings } from '../../storage';
import { applyCheck, daysBefore, localDay, type ScoreBatch } from '../../radar';
import { groupOf, isMatchV2, MATCH_DIMENSIONS, NoResumeError, NO_RESUME_MESSAGE, type EngineApi, type RadarCategory, type RadarData, type RadarJob, type RadarScore } from '../../contracts';
import { eng } from '../../../tests/fixtures/personas/eng';
import type { RadarCheck } from './useRadarRun';

let host: HTMLDivElement;
let root: Root;
let engine: EngineApi;
const today = localDay();
const job = (id: string, company: string, days: number): RadarJob => ({ id: `${company}:${id}`, company, title: `Fixture ${id}`, location: 'China, Shanghai', postedOn: daysBefore(today, days), url: `https://example.com/${id}` });
const score = (value: number, category: RadarCategory): RadarScore => ({ dimensions: MATCH_DIMENSIONS.map(dimension => ({ dimension, score: value })), aiRelated: true, newGradOk: true, category, reason: '虚构理由', summary: '虚构摘要', scoredAt: 'x' });
const data = (): RadarData => ({
  jobs: [job('tech-new', 'NVIDIA', 1), job('product-new', 'Intel', 0), job('tech-old', 'NVIDIA', 14), job('other-old', 'Intel', 13)],
  seen: { 'NVIDIA:tech-new': today, 'Intel:product-new': today, 'NVIDIA:tech-old': daysBefore(today, 3), 'Intel:other-old': daysBefore(today, 3) },
  scores: { 'NVIDIA:tech-new': score(80, 'tech'), 'Intel:product-new': score(70, 'product'), 'NVIDIA:tech-old': score(60, 'tech'), 'Intel:other-old': score(50, 'other') },
  details: Object.fromEntries(['NVIDIA:tech-new', 'Intel:product-new', 'NVIDIA:tech-old', 'Intel:other-old'].map(id => [id, `We are building fictional systems for ${id}. Requirements: Python and machine learning.`])),
  lastCheck: { at: new Date().toISOString(), companies: [{ company: 'NVIDIA', status: 'ok', found: 2 }, { company: 'Intel', status: 'ok', found: 2 }] },
});

const render = (radarCheck: RadarCheck = vi.fn(), radarScore?: ScoreBatch) => act(async () => { root.render(<App engineFactory={() => engine} radarCheck={radarCheck} radarScore={radarScore} />); });
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)!;
const click = (text: string) => act(async () => { button(text).click(); });
const titles = () => [...host.querySelectorAll('.nr b')].map(el => el.textContent);
const groups = () => [...host.querySelectorAll('.ph')].map(h => h.textContent);
const detail = () => host.querySelector('[aria-label="选中的岗位"]')!;
const headline = () => host.querySelector('.rt [role=status]')!.textContent;
const filters = () => [...host.querySelectorAll('[aria-label="按类别看"] button')].map(b => b.textContent);

beforeEach(async () => {
  fakeBrowser.reset();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState(null, '', '#radar');
  await writeSettings({ apiKey: 'fixture-only' });
  await writeProfile(eng);
  await writeRadar(data());
  engine = {
    buildInterviewPack: vi.fn(), buildTailoring: vi.fn(), buildOpenAnswer: vi.fn(), extractResumeText: vi.fn(), tidyResume: vi.fn(), splitFields: vi.fn(), scoreRadarBatch: vi.fn(),
    buildMatch: vi.fn<EngineApi['buildMatch']>(async ({ jd }) => ({ company: '模型写的公司', role: '模型写的岗位', summary: matchFixture({ jdSourceId: jd.id }) })),
  };
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('筛选按钮', () => {
  it('「全部 / 技术 / 产品 / 其他」带个数，换着看；切回全部都在，存着的数据没动', async () => {
    const before = await readRadar();
    await render();
    expect(filters()).toEqual(['全部4', '技术2', '产品1', '其他1']);
    expect(host.querySelector('[aria-label="按类别看"] [aria-pressed=true]')?.textContent).toBe('全部4');
    await click('技术2');
    expect(titles()).toEqual(['Fixture tech-new', 'Fixture tech-old']);
    expect(groups()).toEqual(['今天新出现1 个', '更早（14 天内发布的）1 个']);
    expect(filters()).toEqual(['全部4', '技术2', '产品1', '其他1']);
    await click('产品1');
    expect(titles()).toEqual(['Fixture product-new']);
    expect(detail().querySelector('h2')?.textContent).toBe('Fixture product-new');
    await click('全部4');
    expect(titles()).toHaveLength(4);
    expect(await readRadar()).toEqual(before);
  });

  it('这一类没有岗位时说清楚，筛选按钮还在', async () => {
    const some = data();
    some.jobs = some.jobs.filter(j => j.id !== 'Intel:other-old');
    await writeRadar(some);
    await render();
    await click('其他0');
    expect(titles()).toEqual([]);
    expect(host.querySelector('.list')?.textContent).toContain('该类别暂无岗位');
    await click('全部3');
    expect(titles()).toHaveLength(3);
  });
});

describe('快满 14 天', () => {
  it('第 14 天的标「今天后不再显示」，别的不标', async () => {
    await render();
    const marked = [...host.querySelectorAll('.nr')].filter(r => r.textContent?.includes('今天后不再显示')).map(r => r.querySelector('b')?.textContent);
    expect(marked).toEqual(['Fixture tech-old']);
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.nr')].find(r => r.textContent?.includes('tech-old'))!.click());
    expect(detail().textContent).toContain('今天后不再显示');
  });
});

describe('收进来', () => {
  it('进「待投递」，公司、岗位名、全文、网址都带上，自动生成完整匹配度；岗位留在列表里，按钮换成「已收进来，查看」', async () => {
    await render();
    await click('收进来');
    const saved = await readJobs();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ company: 'NVIDIA', role: 'Fixture tech-new', lang: 'en', stage: 'collected', interviewNotes: [], jd: { kind: 'jd', lang: 'en', url: 'https://example.com/tech-new', text: data().details!['NVIDIA:tech-new'] } });
    expect(saved[0]!.jd.id).toBe(`jd:${saved[0]!.id}`);
    expect(groupOf(saved[0]!)).toBe('todo');
    expect(isMatchV2(saved[0]!.match)).toBe(true);
    expect(engine.buildMatch).toHaveBeenCalledTimes(1);
    expect(engine.buildMatch).toHaveBeenCalledWith({ jd: saved[0]!.jd, profile: eng });
    expect((await readJobs()).map(groupOf)).toEqual(['todo']);
    expect(titles()).toHaveLength(4);
    expect(host.querySelector('.nr')?.textContent).toContain('已收进来');
    expect(button('收进来')).toBeUndefined();
    expect(button('不感兴趣')).toBeUndefined();
    await click('已收进来，查看');
    expect(window.location.hash).toContain(saved[0]!.id);
    expect(host.querySelector('[aria-label="岗位详情"] h2')?.textContent).toBe('NVIDIA');
  });

  it('连点两下只收一个、只调一次模型；生成的时候说一声，离开这一页也照样存上', async () => {
    let finish!: () => void;
    vi.mocked(engine.buildMatch).mockImplementation(({ jd }) => new Promise(ok => { finish = () => ok({ company: '', role: '', summary: matchFixture({ jdSourceId: jd.id }) }); }));
    await render();
    const collect = button('收进来');
    await act(async () => { collect.click(); collect.click(); });
    expect(await readJobs()).toHaveLength(1);
    expect(engine.buildMatch).toHaveBeenCalledTimes(1);
    expect(detail().textContent).toContain('正在生成匹配度');
    await act(async () => host.querySelector<HTMLButtonElement>('nav [aria-label="我的投递"]')!.click());
    await act(async () => finish());
    expect(isMatchV2((await readJobs())[0]!.match)).toBe(true);
  });

  it('收进来正在生成时，岗位详情里不能再点一次生成', async () => {
    let finish!: () => void;
    vi.mocked(engine.buildMatch).mockImplementation(({ jd }) => new Promise(ok => { finish = () => ok({ company: '', role: '', summary: matchFixture({ jdSourceId: jd.id }) }); }));
    await render();
    await click('收进来'); await click('已收进来，查看');
    expect(button('正在生成匹配度…').disabled).toBe(true);
    await act(async () => finish());
    expect(isMatchV2((await readJobs())[0]!.match)).toBe(true);
    expect(engine.buildMatch).toHaveBeenCalledTimes(1);
  });

  it('匹配度没生成成功：岗位照样收进来，说明原因和怎么补', async () => {
    vi.mocked(engine.buildMatch).mockRejectedValue(new Error('网络断了'));
    await render();
    await click('收进来');
    const saved = await readJobs();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.match).toBeUndefined();
    expect(detail().querySelector('[role=alert]')?.textContent).toContain('网络断了');
    expect(detail().textContent).toContain('匹配度尚未生成，可在岗位详情中生成');
    expect(button('已收进来，查看')).toBeTruthy();
    // 在「我的投递」里删掉这个岗位以后，又能收，旧的报错不留着
    await act(async () => writeJobs([]));
    expect(button('收进来')).toBeTruthy();
    expect(detail().querySelector('[role=alert]')).toBeNull();
  });

  it('没填 key：岗位照样收进来，不调模型；没导入简历时说先导入简历', async () => {
    await writeSettings({ apiKey: null });
    await render();
    await click('收进来');
    expect(await readJobs()).toHaveLength(1);
    expect(engine.buildMatch).not.toHaveBeenCalled();
    expect(detail().querySelector('[role=alert]')?.textContent).toContain('API key');
    await writeSettings({ apiKey: 'fixture-only' });
    vi.mocked(engine.buildMatch).mockRejectedValue(new NoResumeError());
    await act(async () => host.querySelectorAll<HTMLButtonElement>('.nr')[1]!.click());
    await click('收进来');
    expect(await readJobs()).toHaveLength(2);
    expect(detail().querySelector('[role=alert]')?.textContent).toContain(NO_RESUME_MESSAGE);
  });

  it('早就在网页上收过同一个网址的：直接显示已收进来', async () => {
    await render();
    await click('收进来');
    const [existing] = await readJobs();
    await act(async () => root.unmount());
    await writeJobs([{ ...existing!, id: 'by-hand' }]);
    root = createRoot(host);
    await render();
    expect(button('已收进来，查看')).toBeTruthy();
    expect(engine.buildMatch).toHaveBeenCalledTimes(1);
  });
});

describe('不感兴趣', () => {
  it('从列表消失，选中下一个；重新查、重新打开都不再出现', async () => {
    const check: RadarCheck = async (before, { save }) => {
      const next = applyCheck(before, [{ company: 'NVIDIA', status: 'ok', jobs: data().jobs.filter(j => j.company === 'NVIDIA'), dropped: { intern: 0, outside: 0, management: 0, old: 0, unreadable: 0 } }], new Date().toISOString(), today);
      await save(next);
      return next;
    };
    await render(check);
    await click('不感兴趣');
    expect(titles()).toEqual(['Fixture product-new', 'Fixture tech-old', 'Fixture other-old']);
    expect(detail().querySelector('h2')?.textContent).toBe('Fixture product-new');
    expect((await readRadar()).dismissed).toEqual(['NVIDIA:tech-new']);
    expect(await readJobs()).toEqual([]);
    await click('查询新岗位');
    expect(titles()).not.toContain('Fixture tech-new');
    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    expect(titles()).not.toContain('Fixture tech-new');
    expect(filters()[0]).toBe('全部3');
  });

  it('查询要跑好几分钟：这中间点的「不感兴趣」，查完不会被盖掉', async () => {
    let finish!: () => void;
    const check: RadarCheck = async (before, { save }) => { await new Promise<void>(ok => { finish = ok; }); await save(before); return before; };
    await render(check);
    await click('查询新岗位');
    await click('不感兴趣');
    await act(async () => finish());
    expect((await readRadar()).dismissed).toEqual(['NVIDIA:tech-new']);
    expect(titles()).not.toContain('Fixture tech-new');
  });

  it('另一个主页面点了不感兴趣：这一页也跟着少掉', async () => {
    await render();
    expect(titles()).toContain('Fixture tech-new');
    await act(async () => { await writeRadar({ ...data(), dismissed: ['NVIDIA:tech-new'] }); });
    expect(titles()).not.toContain('Fixture tech-new');
  });

  it('过了半夜：昨天最后一天的岗位不再列出，「今天新出现」变成更早', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const late = new Date(); late.setHours(23, 59, 0, 0); vi.setSystemTime(late);
      await render();
      expect(titles()).toContain('Fixture tech-old');
      await act(async () => { vi.advanceTimersByTime(2 * 60_000); });
      expect(titles()).not.toContain('Fixture tech-old');
      expect(groups().join()).not.toContain('今天新出现');
    } finally { vi.useRealTimers(); }
  });

  it('今天的新岗位一个都没通过：写出筛掉了几个', async () => {
    const all = data();
    all.jobs = all.jobs.slice(0, 2);
    for (const { id } of all.jobs) all.scores![id] = { ...all.scores![id]!, aiRelated: false };
    await writeRadar(all);
    await render();
    expect(host.querySelector('.none')?.textContent).toContain('今天已筛除 2 个');
  });

  it('打分用现在的 key：中途换了就用新的，删掉了就停下，不再用旧的', async () => {
    const unscored = data(); delete unscored.scores;
    await writeRadar(unscored);
    const keys: string[] = [];
    engine.scoreRadarBatch = vi.fn(async () => ({ scores: {}, problems: {} }));
    await act(async () => { root.render(<App engineFactory={({ apiKey }) => { keys.push(apiKey); return engine; }} radarCheck={vi.fn()} />); });
    await writeSettings({ apiKey: 'fixture-new' });
    await click('继续评分');
    expect([...new Set(keys)]).toEqual(['fixture-new']);
    keys.length = 0;
    await writeSettings({ apiKey: null });
    await click('继续评分');
    expect(keys).toEqual([]);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('API key');
  });

  it('同一轮评分中途删掉 key：后面的批次停下，不再用旧的', async () => {
    const many = data(); delete many.scores;
    many.jobs = Array.from({ length: 35 }, (_, i) => job(`many-${i}`, 'NVIDIA', 1));
    many.details = Object.fromEntries(many.jobs.map(j => [j.id, '虚构岗位描述']));
    await writeRadar(many);
    const release: (() => void)[] = [];
    engine.scoreRadarBatch = vi.fn<EngineApi['scoreRadarBatch']>(({ jobs }) => new Promise(done => { release.push(() => done({ scores: Object.fromEntries(jobs.map(j => { const { scoredAt: _at, ...rest } = score(70, 'tech'); return [j.id, rest]; })), problems: {} })); }));
    await render();
    await click('继续评分');
    expect(engine.scoreRadarBatch).toHaveBeenCalledTimes(2);
    await writeSettings({ apiKey: null });
    await act(async () => { release.forEach(go => go()); await new Promise(r => setTimeout(r, 0)); });
    expect(engine.scoreRadarBatch).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('API key');
  });

  it('昨天有不感兴趣的、今天新来的全部没通过：两件事都说', async () => {
    const all = data();
    all.jobs = [all.jobs[0]!, all.jobs[2]!];
    all.scores!['NVIDIA:tech-new'] = { ...all.scores!['NVIDIA:tech-new']!, aiRelated: false };
    await writeRadar({ ...all, dismissed: ['NVIDIA:tech-old'] });
    await render();
    expect(host.querySelector('.none')?.textContent).toContain('1 个符合条件的岗位已标为「不感兴趣」');
    expect(host.querySelector('.none')?.textContent).toContain('今天已筛除 1 个');
  });

  it('全都点了不感兴趣：说清楚，不说成「没有符合条件的岗位」', async () => {
    await writeRadar({ ...data(), dismissed: data().jobs.map(j => j.id) });
    await render();
    expect(host.querySelector('.none h3')?.textContent).toBe('岗位已全部看完');
    expect(host.textContent).not.toContain('没有符合条件的岗位');
  });
});

describe('顶部说明', () => {
  it('有新的：今天 N 个新的 · 上次查几点', async () => {
    await render();
    expect(headline()).toMatch(/^今天新增 2 个，更新于今天 \d\d:\d\d$/);
  });
  it('今天没有新的', async () => {
    await writeRadar({ ...data(), seen: {} });
    await render();
    expect(headline()).toMatch(/^今天暂无新岗位，更新于今天/);
  });
  it('还没查过', async () => {
    await writeRadar({ seen: {}, jobs: [] });
    await render();
    expect(headline()).toBe('');
  });
  it('还有岗位没打分：顶部说还没打完，下面写几个、多少钱', async () => {
    const { scores: _scores, ...unscored } = data();
    await writeRadar(unscored);
    await render();
    expect(headline()).toMatch(/^评分未完成，更新于今天/);
    expect(host.querySelector('.score')?.textContent).toContain('4 个岗位待评分');
  });
  it('正在打分：写打到第几个', async () => {
    const { scores: _scores, ...unscored } = data();
    await writeRadar(unscored);
    let finish!: () => void;
    await render(undefined, () => new Promise(ok => { finish = () => ok({ scores: data().scores!, problems: {} }); }));
    await click('继续评分');
    expect(headline()).toBe('正在评分 0 / 4…');
    await act(async () => finish());
    expect(titles()).toHaveLength(4);
  });
});

describe('从看板点进来', () => {
  it('网址带着岗位 id：直接选中那一个；点别的照样能换', async () => {
    const target = data().jobs[2]!;
    window.history.replaceState(null, '', `#radar/${encodeURIComponent(target.id)}`);
    await render();
    expect(detail().querySelector('h2')?.textContent).toBe(target.title);
    const other = [...host.querySelectorAll<HTMLElement>('.nr')].find(row => row.querySelector('b')?.textContent !== target.title)!;
    await act(async () => other.click());
    expect(detail().querySelector('h2')?.textContent).toBe(other.querySelector('b')?.textContent);
  });
});

describe('出错以后的下一步', () => {
  it('没填 key 就收：岗位收进来，提示里能直接去设置', async () => {
    await writeSettings({ apiKey: null });
    await render();
    await click('收进来');
    expect(await readJobs()).toHaveLength(1);
    expect(detail().querySelector('[role=alert]')?.textContent).toContain('API key');
    await click('前往设置');
    expect(window.location.hash).toBe('#key');
  });
});
