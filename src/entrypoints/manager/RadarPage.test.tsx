// @vitest-environment happy-dom
// 「新岗位」页（岗位雷达，任务单 07）：目录最上面有这一项，点「现在查一下」列出清单，查到的存进本机。
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { App } from './App';
import { readRadar, writeRadar, writeSettings } from '../../storage';
import { localDay, daysBefore, type SiteResult } from '../../radar';
import type { RadarJob } from '../../contracts';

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

const render = (radarCheck: Parameters<typeof App>[0]['radarCheck']) => act(async () => { root.render(<App engineFactory={engineFactory} radarCheck={radarCheck} />); });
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
    expect(host.textContent).toContain('还没查过');
  });

  it('点「现在查一下」：列出岗位名、公司、城市、发布了几天，存进本机并记下见过的岗位', async () => {
    let finish!: (results: SiteResult[]) => void;
    const check = vi.fn((onProgress: (text: string) => void) => { onProgress('正在查 NVIDIA…'); return new Promise<SiteResult[]>(ok => { finish = ok; }); });
    await render(check);
    await act(async () => button('现在查一下').click());
    expect(button('正在查…').disabled).toBe(true);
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
    expect(host.querySelector('.radar-meta')?.textContent).toContain('今天 3 个新的');
    expect(host.querySelector('nav [aria-label="新岗位"]')?.textContent).toBe('新岗位3');
    const saved = await readRadar();
    expect(saved.jobs).toHaveLength(3);
    expect(saved.seen).toEqual({ 'NVIDIA:a': today, 'Intel:b': today, 'Intel:c': today });
  });

  it('一家没拉到时明说是哪家、为什么，不悄悄显示成没有岗位', async () => {
    await writeRadar({ seen: {}, jobs: [job('old', 'Intel', 'Compiler Engineer', 'PRC, Shanghai', 5)] });
    await render(async () => [
      { company: 'NVIDIA', status: 'rate-limited', jobs: [], dropped: none, error: '招聘网站说请求太多（429），今天先不查了' },
      { company: 'Intel', status: 'skipped', jobs: [], dropped: none, error: '前面遇到请求太多，这次先不查' },
    ]);
    await act(async () => button('现在查一下').click());
    const alert = host.querySelector('[role=alert]')?.textContent ?? '';
    expect(alert).toContain('NVIDIA 这次没查到：招聘网站说请求太多（429），今天先不查了');
    expect(alert).toContain('Intel 这次没查到');
    expect(groups()).toEqual(['更早（14 天内发布的） · 1 个']);
    expect(rows()).toEqual([['Compiler Engineer', 'Intel·上海·5 天前发布']]);
  });

  it('查过但 14 天内没有岗位时说清楚', async () => {
    await render(async () => [
      { company: 'NVIDIA', status: 'ok', jobs: [], dropped: none }, { company: 'Intel', status: 'ok', jobs: [], dropped: none },
    ]);
    await act(async () => button('现在查一下').click());
    expect(host.textContent).toContain('14 天内没有新发布的岗位');
  });
});

describe('新岗位页：左右分栏、两段、翻页', () => {
  // 25 个岗位：3 个今天第一次见到，22 个以前见过（前天）
  const jobs = Array.from({ length: 25 }, (_, i) => job(`j${String(i).padStart(2, '0')}`, i % 2 ? 'Intel' : 'NVIDIA', `Fixture Role ${String(i).padStart(2, '0')}`, 'PRC, Shanghai', i % 10));
  const seen = Object.fromEntries(jobs.map((j, i) => [j.id, i < 3 ? today : daysBefore(today, 2)]));

  beforeEach(async () => {
    await writeRadar({ seen, jobs, lastCheck: { at: new Date().toISOString(), companies: [{ company: 'NVIDIA', status: 'ok', found: 13 }, { company: 'Intel', status: 'ok', found: 12 }] } });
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
    expect(detail()?.textContent).not.toMatch(/收进来|不感兴趣/);
  });

  it('点另一行，右边换成那个岗位', async () => {
    const third = host.querySelectorAll<HTMLButtonElement>('.radar-row')[4]!;
    const title = third.querySelector('strong')!.textContent;
    await act(async () => third.click());
    expect(third.getAttribute('aria-current')).toBe('true');
    expect(host.querySelectorAll('.radar-row[aria-current=true]')).toHaveLength(1);
    expect(detail()?.querySelector('h2')?.textContent).toBe(title);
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
