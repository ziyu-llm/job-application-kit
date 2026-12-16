// @vitest-environment happy-dom
// 看板页（v0.3 任务单 04）：首页、待办的按钮、数跟着岗位变
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { jobTodo, setGroup, sourceId, withTodoAdded, type EngineApi, type Job } from '../../contracts';
import { localDay } from '../../radar';
import { readJobs, readTodos, updateJobs, updateTodos, writeJobs, writeRadar } from '../../storage';
import { App } from './App';

let host: HTMLDivElement; let root: Root;
const job = (id: string, more: Partial<Job> = {}): Job => ({
  id, company: `${id} 公司`, role: `${id} 岗位`, lang: 'zh', stage: 'collected', createdAt: new Date().toISOString(),
  jd: { id: sourceId.jd(id), kind: 'jd', lang: 'zh', text: '虚构岗位描述', url: `https://example.com/${id}` }, interviewNotes: [], ...more,
});
const opened = (id: string, more: Partial<Job> = {}) => job(id, { stage: 'applying', progress: { resume: 'done', applyOpenedAt: new Date().toISOString() }, ...more });
const tile = (label: string) => host.querySelector(`section.tile[aria-label="${label}"]`)!;
const rows = () => [...host.querySelectorAll('.td li .w b')].map(b => b.textContent);
const click = (selector: string) => act(async () => { const el = host.querySelector<HTMLElement>(selector); if (!el) throw new Error(`没有：${selector}`); el.click(); });
async function open(jobs: Job[], planned: Job[] = []) {
  await writeJobs(jobs); for (const one of [...planned].reverse()) await updateTodos(localDay(), state => withTodoAdded(state, jobTodo(one))); window.history.replaceState(null, '', '/manager.html');
  await act(async () => root.render(<App engineFactory={() => ({}) as EngineApi} />));
}
beforeEach(() => {
  fakeBrowser.reset(); (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('看板', () => {
  it('不带网址打开就是看板；没有岗位时给下一步，不画图', async () => {
    await open([]);
    expect(host.querySelector('.nav [aria-current=page]')?.textContent).toBe('看板');
    expect(host.textContent).toContain('收进第一个岗位'); expect(host.querySelector('svg.ch')).toBeNull();
    await click('.t-first .btn'); expect(location.hash).toBe('#radar');
  });

  it('数和图跟着换组、删除变', async () => {
    await open([job('甲'), job('乙')]);
    const donut = () => host.querySelector('.t-donut svg')!.getAttribute('aria-label');
    const funnel = () => host.querySelector('.t-funnel svg')!.getAttribute('aria-label');
    expect(donut()).toBe('共 2 个岗位：待投递 2 个，已投递 0 个，面试中 0 个，已结束 0 个');
    await act(async () => updateJobs(['甲'], one => setGroup(one, 'submitted')));
    expect(donut()).toContain('已投递 1 个'); expect(funnel()).toBe('新增岗位 2 个；已投递 1 个，转化率 50%；进入面试 0 个，转化率 0%');
    expect(host.querySelector('.t-wait')!.textContent).toContain('共 1 个待回复');
    await act(async () => updateJobs(['甲'], () => null));
    expect(donut()).toContain('共 1 个岗位'); expect(funnel()).toContain('已投递 0 个');
  });

  it('待办：不自动列；打勾不改岗位、存得住；移出能撤销；直接写的放最上面', async () => {
    const jobs = [opened('甲'), job('乙', { group: 'interviewing' })];
    await open(jobs); expect(rows()).toEqual([]); expect(tile('今日待办').textContent).toContain('可添加到今日待办');
    await act(async () => { for (const one of [...jobs].reverse()) await updateTodos(localDay(), state => withTodoAdded(state, jobTodo(one))); });
    const before = await readJobs();
    expect(rows()).toEqual(['甲 公司', '乙 公司']);
    await click('.td .ck'); expect(host.querySelector('.td .ck')!.getAttribute('aria-checked')).toBe('true');
    expect(await readJobs()).toEqual(before); expect((await readTodos())?.done).toEqual(['job:甲']);
    await click('.td .rm'); expect(rows()).toEqual(['乙 公司']);
    await click('.toast button'); expect(rows()).toEqual(['甲 公司', '乙 公司']);
    await act(async () => {
      const field = host.querySelector<HTMLInputElement>('.tdf input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '给推荐人回信');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('form.tdf')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(rows()).toEqual(['给推荐人回信', '甲 公司', '乙 公司']);
    await act(async () => host.querySelector('.td .grip')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })));
    expect(rows()).toEqual(['甲 公司', '给推荐人回信', '乙 公司']);
  });

  it('待办按钮直达：继续填写打开投递页，添加面经去面试准备；链接不能用就去岗位详情', async () => {
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({ id: 7 } as never);
    const broken = opened('丙', { createdAt: '2026-12-01T00:00:00Z' }); delete broken.jd.url;
    const jobs = [opened('甲'), broken, job('乙', { group: 'interviewing' })]; await open(jobs, jobs);
    await click('[aria-label="继续填写：甲 公司"]'); expect(create).toHaveBeenCalledWith({ url: 'https://example.com/甲' });
    await click('[aria-label="添加面经：乙 公司"]'); expect(location.hash).toBe(`#prep/${encodeURIComponent('乙')}`);
    await click('.nav .it'); await click('[aria-label="继续填写：丙 公司"]');
    expect(location.hash).toBe(`#job/${encodeURIComponent('丙')}`); expect(create).toHaveBeenCalledTimes(1);
  });

  it('今日新岗位：没查过给「查询新岗位」；查到了按匹配度列出来', async () => {
    await open([job('甲')]);
    expect(tile('今日新岗位').textContent).toContain('查询新岗位');
    const today = localDay(); const score = (n: number) => ({ dimensions: (['skills', 'experience', 'education', 'domain'] as const).map(dimension => ({ dimension, score: n })), aiRelated: true, newGradOk: true, category: 'tech' as const, reason: '虚构', summary: '虚构', scoredAt: today });
    const one = (id: string, company: string) => ({ id, company, title: `${id} 岗`, location: 'China, Shanghai', postedOn: today, url: `https://example.com/r/${id}` });
    await act(async () => writeRadar({ seen: { r1: today, r2: today }, jobs: [one('r1', 'NVIDIA'), one('r2', 'Intel')], scores: { r1: score(60), r2: score(80) }, lastCheck: { at: new Date().toISOString(), companies: [] } }));
    expect([...host.querySelectorAll('.nj b')].map(b => b.textContent)).toEqual(['r2 岗', 'r1 岗']);
    expect(host.querySelector('.nj .sub')!.textContent).toBe('Intel，上海');
  });
});
