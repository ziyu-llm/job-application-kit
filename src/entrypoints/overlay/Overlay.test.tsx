// @vitest-environment happy-dom
// 浮窗在其他网页上的三种内容。岗位、人物都是虚构的
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { jobTodo, withTodoAdded, type Job, type RadarData, type RadarScore } from '../../contracts';
import { daysBefore, localDay } from '../../radar';
import { updateTodos, writeJobs, writeRadar } from '../../storage';
import { writeRadarProgress } from '../../storage/radar-run';
import type { PanelConnection } from '../sidepanel/connection';
import { Overlay } from './Overlay';

let host: HTMLDivElement; let root: Root;
const today = localDay();
const sent = vi.fn(async (_message: unknown) => undefined);
const created = vi.fn(async (_tab: { url: string }) => ({}));
/** 没有网申表的网页 */
const blank = { frames: async () => [0], ask: async () => null, readJob: async () => null } as unknown as PanelConnection;
const score = (value: number): RadarScore => ({ dimensions: (['skills', 'experience', 'education', 'domain'] as const).map(dimension => ({ dimension, score: value })), aiRelated: true, newGradOk: true, category: 'tech', reason: '虚构理由', summary: '虚构摘要', scoredAt: today } as RadarScore);
const radarWith = (count: number, extra: Partial<RadarData> = {}): RadarData => {
  const jobs = Array.from({ length: count }, (_, i) => ({ id: `Intel:${i}`, company: 'Intel', title: `虚构岗位 ${i}`, location: 'China, Shanghai', postedOn: daysBefore(today, i), url: `https://example.com/${i}` }));
  return { jobs, seen: Object.fromEntries(jobs.map(job => [job.id, today])), scores: Object.fromEntries(jobs.map((job, i) => [job.id, score(90 - i)])), lastCheck: { at: new Date().toISOString(), companies: [{ company: 'Intel', status: 'ok', found: count }] }, ...extra } as RadarData;
};
const show = async () => { await act(async () => { root.render(<Overlay tabId={7} connection={blank} />); }); await act(async () => { await new Promise(done => setTimeout(done, 0)); }); };
const body = () => host.querySelector('.popb')!.textContent!;
const find = (text: string) => [...host.querySelectorAll<HTMLElement>('button, a')].find(one => one.textContent === text)!;
const click = (text: string) => act(async () => { find(text).click(); });

beforeEach(() => {
  fakeBrowser.reset(); sent.mockClear(); created.mockClear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  Object.assign(fakeBrowser.runtime, { sendMessage: sent });
  Object.assign(fakeBrowser.tabs, { create: created, sendMessage: vi.fn(async () => {}), getZoom: vi.fn(async () => 1), onZoomChange: { addListener() {}, removeListener() {} } });
  Object.assign(navigator.locks, { query: async () => ({ held: [{ name: 'radar-run' }] }) });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('有新岗位：列最近 5 个和匹配度，点了在新标签页打开主页面', async () => {
  await writeRadar(radarWith(7)); await show();
  expect(body()).toContain('最近更新'); expect(body()).toContain('今天新增 7 个');
  expect(host.querySelectorAll('.pnj')).toHaveLength(5);
  await act(async () => { host.querySelector<HTMLElement>('.pnj')!.click(); });
  expect(created.mock.calls[0]![0].url).toMatch(/manager\.html#radar\/Intel/);
});

it('没查过：「开始查询」交给后台；等的时候显示进度，中断了能重试', async () => {
  await show(); expect(body()).toContain('查询新岗位');
  await click('开始查询');
  expect(sent).toHaveBeenCalledWith({ type: 'RADAR_CHECK' }); expect(body()).toContain('正在查询');
  await act(async () => { await writeRadarProgress({ text: '正在查询 Intel，第 2 页…', error: '' }); });
  expect(body()).toContain('查询 Intel，第 2 页');
  await act(async () => { await writeRadarProgress({ text: null, error: '请先在「设置」里填写 Claude API key，再进行评分。' }); });
  expect(host.querySelector('[role=alert]')?.textContent).toContain('API key'); expect(find('前往设置')).toBeTruthy(); expect(find('开始查询')).toBeTruthy();
  Object.assign(navigator.locks, { query: async () => ({ held: [] }) });
  await act(async () => { await writeRadarProgress({ text: '正在查询…', error: '' }); });
  expect(body()).toContain('查询中断，请重试。');
});

it('近 14 天没有新岗位：给今日待办；还没评分的不说成没有', async () => {
  const job = { id: 'one', company: '云杉智能', role: '算法工程师', lang: 'zh', stage: 'applying', group: 'interviewing', createdAt: '2026-12-01T00:00:00Z', interviewNotes: [], jd: { id: 'jd:one', kind: 'jd', lang: 'zh', text: '虚构岗位描述' } } as Job;
  await writeJobs([job]); await writeRadar(radarWith(0)); await show();
  expect(body()).toContain('暂无待办事项'); expect(body()).not.toContain('云杉智能');
  await act(async () => { await updateTodos(today, state => withTodoAdded(withTodoAdded(state, jobTodo(job)), { id: 'm1', text: '给推荐人回信' })); });
  expect(body()).toContain('给推荐人回信');
  expect(body()).toContain('今日待办'); expect(body()).toContain('近 14 天暂无新岗位'); expect(body()).toContain('云杉智能');
  await click('添加面经'); expect(created.mock.calls[0]![0].url).toContain('#prep/one');
  await act(async () => { await writeRadar({ ...radarWith(2, { scores: {} }), details: { 'Intel:0': '虚构全文', 'Intel:1': '虚构全文' } }); });
  expect(body()).toContain('2 个岗位待评分'); expect(body()).not.toContain('暂无新岗位');
});

it('今天没查全：说清楚，能重新查，不说成没有新岗位', async () => {
  await writeRadar(radarWith(0, { lastCheck: { at: new Date().toISOString(), companies: [{ company: 'Intel', status: 'failed', found: 0 }] } } as unknown as Partial<RadarData>));
  await writeRadarProgress({ text: null, error: '网络连接失败，请重试。' }); await show();
  expect(body()).toContain('部分公司今天未查到'); expect(body()).not.toContain('暂无新岗位'); expect(body()).toContain('网络连接失败');
  await click('重新查询'); expect(sent).toHaveBeenCalledWith({ type: 'RADAR_CHECK' });
});

it('最近更新按发布时间排，不按匹配度', async () => {
  const radar = radarWith(7); radar.scores = Object.fromEntries(radar.jobs.map((job, i) => [job.id, score(70 + i)]));
  await writeRadar(radar); await show();
  expect([...host.querySelectorAll('.pnj b')].map(one => one.textContent)).toEqual([0, 1, 2, 3, 4].map(i => `虚构岗位 ${i}`));
});

it('查询时后台被停掉、再没有消息来：自己看出来断了', async () => {
  vi.useFakeTimers();
  try {
    await writeRadarProgress({ text: '正在查询…', error: '' });
    await act(async () => { root.render(<Overlay tabId={7} connection={blank} />); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); }); expect(body()).toContain('正在查询');
    Object.assign(navigator.locks, { query: async () => ({ held: [] }) });
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); }); expect(body()).toContain('查询中断');
  } finally { vi.useRealTimers(); }
});

it('点 × 告诉后台关掉', async () => {
  await show(); await act(async () => { host.querySelector<HTMLElement>('[aria-label="关闭"]')!.click(); });
  expect(sent).toHaveBeenCalledWith({ type: 'OVERLAY_CLOSE' });
});
