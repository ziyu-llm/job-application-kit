// 侧边栏和管理页是两个页面，各自加载一份存储代码；这里用加载两份来代表两个页面。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { emptyRadar, type Job, type StoredData } from '../contracts';
import { restoreManagerBackup } from '../entrypoints/manager/useManagerJobs';

const job = (id: string): Job => ({ id, company: '', role: '', lang: 'zh', jd: { id: `jd:${id}`, kind: 'jd', lang: 'zh', text: id }, interviewNotes: [], stage: 'collected', createdAt: '', findings: [], confirmedFindings: [] });
async function twoPages() {
  const one = await import('./index');
  vi.resetModules();
  const two = await import('./index');
  expect(two.updateJobs).not.toBe(one.updateJobs);
  return [one, two] as const;
}
beforeEach(() => fakeBrowser.reset());

describe('两个页面同时存', () => {
  it('各收一个、各改一个岗位，都留下', async () => {
    const [one, two] = await twoPages();
    await one.writeJobs([job('a'), job('b')]);
    await Promise.all([
      one.addJob(job('c'), () => undefined), two.addJob(job('d'), () => undefined),
      one.updateJobs(['a'], j => ({ ...j, role: '甲' })), two.updateJobs(['b'], j => ({ ...j, role: '乙' })),
    ]);
    expect((await one.readJobs()).map(j => [j.id, j.role])).toEqual([['a', '甲'], ['b', '乙'], ['c', ''], ['d', '']]);
  });
  it('同一个岗位同时收，只加一个，第二个拿到已有的那个', async () => {
    const [one, two] = await twoPages();
    const same = (all: Job[]) => all.find(j => j.jd.text === 'x');
    const found = await Promise.all([one.addJob({ ...job('x') }, same), two.addJob({ ...job('x'), id: 'y' }, same)]);
    expect(found.map(j => j?.id)).toEqual([undefined, 'x']);
    expect(await one.readJobs()).toHaveLength(1);
  });
  it('雷达数据各改一处，都留下', async () => {
    const [one, two] = await twoPages();
    await Promise.all([one.updateRadar(r => ({ ...r, seen: { ...r.seen, a: '1' } })), two.updateRadar(r => ({ ...r, seen: { ...r.seen, b: '2' } }))]);
    expect((await one.readRadar()).seen).toEqual({ a: '1', b: '2' });
  });
});

describe('正在查询新岗位', () => {
  const backup = (radar?: StoredData['radar']): StoredData => ({ profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] }, packs: [job('from-backup')], settings: { apiKey: null }, ...(radar ? { radar } : {}) });
  it('不能导入带雷达数据的备份，什么都没改；查完就能导入', async () => {
    const [one, two] = await twoPages();
    await one.writeJobs([job('mine')]);
    let finish = () => {};
    const run = two.tryRadarRun(() => new Promise<void>(ok => { finish = ok; }));
    await expect(restoreManagerBackup(backup(emptyRadar()))).rejects.toThrow('正在查询新岗位');
    expect((await one.readJobs()).map(j => j.id)).toEqual(['mine']);
    expect(await one.tryRadarRun(async () => 1)).toEqual({ ran: false });
    finish(); await run;
    await restoreManagerBackup(backup({ ...emptyRadar(), seen: { z: '1' } }));
    expect((await one.readJobs()).map(j => j.id)).toEqual(['from-backup']);
    expect((await one.readRadar()).seen).toEqual({ z: '1' });
  });
  it('没有雷达数据的旧备份照样能导入', async () => {
    const [one, two] = await twoPages();
    void two.tryRadarRun(() => new Promise<void>(() => {}));
    await restoreManagerBackup(backup());
    expect((await one.readJobs()).map(j => j.id)).toEqual(['from-backup']);
  });
});
