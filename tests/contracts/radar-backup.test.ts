// 雷达数据（见过的岗位、查到的岗位）进备份文件（任务单 07，产品负责人 2026-12-10 定）。
// v0.1 的旧备份没有这一块，照样能导入，导入时不动本机已有的雷达数据（ADR 0005）。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { makeBackup, parseBackup, type RadarData } from '../../src/contracts';
import { readManagerData, restoreManagerBackup } from '../../src/entrypoints/manager/useManagerJobs';
import { readRadar, writeRadar } from '../../src/storage';

const v01 = readFileSync(resolve(__dirname, '../fixtures/backups/v0.1.backup.json'), 'utf8');

const radar: RadarData = {
  seen: { 'NVIDIA:JR9000001': '2026-12-08', 'Intel:JR9000002': '2026-12-10' },
  jobs: [{ id: 'Intel:JR9000002', company: 'Intel', title: 'AI Software Engineer', location: 'PRC, Shanghai', postedOn: '2026-12-09', url: 'https://intel.wd1.myworkdayjobs.com/en-US/External/job/x' }],
  lastCheck: { at: '2026-12-10T08:00:00.000Z', companies: [{ company: 'NVIDIA', status: 'rate-limited', found: 0, error: '请求太多' }, { company: 'Intel', status: 'ok', found: 1 }] },
};

beforeEach(() => fakeBrowser.reset());

describe('雷达数据和备份', () => {
  it('导出的备份里带着雷达数据，导回来一模一样', async () => {
    await writeRadar(radar);
    const text = JSON.stringify(makeBackup(await readManagerData(), '2026-12-10T09:00:00.000Z'));
    expect(JSON.parse(text).data.radar).toEqual(radar);
    await fakeBrowser.reset();
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await restoreManagerBackup(parsed.data);
    expect(await readRadar()).toEqual(radar);
  });

  it('v0.1 的旧备份没有雷达这一块：照样能导入，本机已有的雷达数据不动', async () => {
    await writeRadar(radar);
    const parsed = parseBackup(v01);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.data.radar).toBeUndefined();
    await restoreManagerBackup(parsed.data);
    expect(await readRadar()).toEqual(radar);
    expect((await readManagerData()).packs).toHaveLength(4);
  });

  it('本机从没查过时读出来是空的', async () => {
    expect(await readRadar()).toEqual({ seen: {}, jobs: [] });
  });

  it('雷达这一块格式不对就整份拒绝；岗位网址不是 http / https 的那条去掉', async () => {
    const base = JSON.parse(v01);
    const bad = parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: { seen: [], jobs: [] } } }));
    expect(bad).toEqual({ ok: false, error: '备份文件不完整：雷达数据不完整' });
    const sneaky = { ...radar, jobs: [...radar.jobs, { ...radar.jobs[0]!, id: 'Intel:x', url: 'javascript:alert(1)' }] };
    const parsed = parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: sneaky } }));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.data.radar!.jobs.map(job => job.id)).toEqual(['Intel:JR9000002']);
  });
});
