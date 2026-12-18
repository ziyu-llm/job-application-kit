// 雷达数据（见过的岗位、查到的岗位）进备份文件（任务单 07，产品负责人 2026-12-10 定）。
// v0.1 的旧备份没有这一块，照样能导入，导入时不动本机已有的雷达数据（ADR 0005）。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { backupSummary, makeBackup, MATCH_DIMENSIONS, parseBackup, summaryText, type RadarData } from '../../src/contracts';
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

  it('任务单 08 加的岗位全文、遇到 429 的公司、不查的公司也进备份；格式不对整份拒绝；全文地址不是 http / https 的去掉', async () => {
    const full: RadarData = {
      ...radar,
      jobs: [{ ...radar.jobs[0]!, detailUrl: 'https://intel.wd1.myworkdayjobs.com/wday/cxs/intel/External/job/x' }],
      details: { 'Intel:JR9000002': '虚构全文：要做的事和要求。' }, blocked: { NVIDIA: '2026-12-10' }, off: ['Apple'],
    };
    await writeRadar(full);
    const text = JSON.stringify(makeBackup(await readManagerData(), '2026-12-10T09:00:00.000Z'));
    await fakeBrowser.reset();
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await restoreManagerBackup(parsed.data);
    expect(await readRadar()).toEqual(full);
    const base = JSON.parse(v01);
    expect(parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: { ...full, off: 'Apple' } } }))).toEqual({ ok: false, error: '备份文件不完整：新岗位设置不完整' });
    expect(parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: { ...full, details: { x: 1 } } } }))).toEqual({ ok: false, error: '备份文件不完整：新岗位的描述不完整' });
    const sneaky = parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: { ...full, jobs: [{ ...full.jobs[0], detailUrl: 'javascript:alert(1)' }] } } }));
    if (!sneaky.ok) throw new Error(sneaky.error);
    expect(sneaky.data.radar!.jobs[0]!.detailUrl).toBeUndefined();
  });

  it('打分结果（任务单 09）、不合格的原因（任务单 16）也进备份；打分结果格式不对整份拒绝', async () => {
    const scored: RadarData = {
      ...radar, scoreProblems: { 'Intel:JR9000002': '回复里漏了这个岗位' },
      scores: { 'Intel:JR9000002': { dimensions: MATCH_DIMENSIONS.map(dimension => ({ dimension, score: 70 })), aiRelated: true, newGradOk: true, category: 'product', reason: '虚构理由。', summary: '虚构摘要。', scoredAt: '2026-12-10T08:00:00.000Z' } },
    };
    await writeRadar(scored);
    const text = JSON.stringify(makeBackup(await readManagerData(), '2026-12-10T09:00:00.000Z'));
    await fakeBrowser.reset();
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await restoreManagerBackup(parsed.data);
    expect(await readRadar()).toEqual(scored);
    const base = JSON.parse(v01);
    const withRadar = (r: unknown) => parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: r } }));
    const score = scored.scores!['Intel:JR9000002']!;
    expect(withRadar({ ...scored, scores: { x: { ...score, dimensions: [] } } })).toEqual({ ok: false, error: '备份文件不完整：新岗位的评分结果不完整' });
    expect(withRadar({ ...scored, scores: { x: { ...score, category: 'design' } } })).toEqual({ ok: false, error: '备份文件不完整：新岗位的评分结果不完整' });
    expect(withRadar({ ...scored, scores: { x: { ...score, aiRelated: 'yes' } } })).toEqual({ ok: false, error: '备份文件不完整：新岗位的评分结果不完整' });
    expect(withRadar({ ...scored, scoreProblems: { x: 1 } })).toEqual({ ok: false, error: '备份文件不完整：新岗位数据不完整' });
    // 以前存过、现在不用的两项（scoreCalls、firstScoreDone）留在备份里也能导入
    expect(withRadar({ ...scored, firstScoreDone: true, scoreCalls: { day: '2026-12-10', count: 2 } }).ok).toBe(true);
  });

  it('任务单 10 加的「不感兴趣」也进备份；不是文字列表就整份拒绝', async () => {
    const data: RadarData = { ...radar, dismissed: ['NVIDIA:JR9000001'] };
    await writeRadar(data);
    const text = JSON.stringify(makeBackup(await readManagerData(), '2026-12-10T09:00:00.000Z'));
    await fakeBrowser.reset();
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await restoreManagerBackup(parsed.data);
    expect(await readRadar()).toEqual(data);
    const raw = JSON.parse(text);
    raw.data.radar.dismissed = [1];
    expect(parseBackup(JSON.stringify(raw))).toEqual({ ok: false, error: '备份文件不完整：新岗位数据不完整' });
  });

  it('本机从没查过时读出来是空的', async () => {
    expect(await readRadar()).toEqual({ seen: {}, jobs: [] });
  });

  it('雷达这一块格式不对就整份拒绝；岗位网址不是 http / https 的那条去掉', async () => {
    const base = JSON.parse(v01);
    const bad = parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: { seen: [], jobs: [] } } }));
    expect(bad).toEqual({ ok: false, error: '备份文件不完整：新岗位数据不完整' });
    const sneaky = { ...radar, jobs: [...radar.jobs, { ...radar.jobs[0]!, id: 'Intel:x', url: 'javascript:alert(1)' }] };
    const parsed = parseBackup(JSON.stringify({ ...base, data: { ...base.data, radar: sneaky } }));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.data.radar!.jobs.map(job => job.id)).toEqual(['Intel:JR9000002']);
  });
});

describe('雷达数据和备份：格式检查、导入失败', () => {
  const base = JSON.parse(v01);
  const withRadar = (r: unknown) => JSON.stringify({ ...base, data: { ...base.data, radar: r } });

  it('上次检查的原因不是文字：整份拒绝', () => {
    const bad = { ...radar, lastCheck: { at: radar.lastCheck!.at, companies: [{ company: 'NVIDIA', status: 'failed', found: 0, error: 42 }] } };
    expect(parseBackup(withRadar(bad))).toEqual({ ok: false, error: '备份文件不完整：新岗位上次查询的记录不完整' });
  });

  it('雷达里有重复的岗位（早先翻页存进去的）：照样能导入，只留一条', () => {
    const dup = { ...radar, jobs: [radar.jobs[0]!, { ...radar.jobs[0]!, title: '另一个' }] };
    const parsed = parseBackup(withRadar(dup));
    expect(parsed.ok && parsed.data.radar!.jobs.map(job => job.id)).toEqual(['Intel:JR9000002']);
  });

  it('只有公司设置不一样：核对时写出来，不说「没有内容」', () => {
    const parsed = parseBackup(JSON.stringify({ app: base.app, version: base.version, data: { profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] }, packs: [], radar: { seen: {}, jobs: [], off: ['Apple'] } } }));
    expect(parsed.ok && summaryText(parsed.summary)).toBe('1 家公司设为不查询');
  });

  it('面试题的依据、追问链坏掉：整份拒绝', () => {
    const at = base.data.packs.findIndex((job: { interviewPack?: unknown }) => job.interviewPack);
    const broken = (change: (pack: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const copy = structuredClone(base); change(copy.data.packs[at].interviewPack); return parseBackup(JSON.stringify(copy));
    };
    expect(broken(() => {}).ok).toBe(true);
    expect(broken(pack => { pack.questions[0].basis = {}; }).ok).toBe(false);
    expect(broken(pack => { pack.drillDowns = [{}]; }).ok).toBe(false);
  });

  it('发布时间读不懂（null）的岗位照样能导入', () => {
    const parsed = parseBackup(withRadar({ ...radar, jobs: [{ ...radar.jobs[0]!, postedOn: null }] }));
    expect(parsed.ok && parsed.data.radar!.jobs[0]!.postedOn).toBeNull();
  });

  it('雷达数据写失败：个人资料和岗位退回导入前的样子，报错', async () => {
    const before = await readManagerData();
    const parsed = parseBackup(withRadar(radar));
    if (!parsed.ok) throw new Error(parsed.error);
    const set = fakeBrowser.storage.local.set.bind(fakeBrowser.storage.local);
    const spy = vi.spyOn(fakeBrowser.storage.local, 'set').mockImplementation(async (items: Record<string, unknown>) => {
      if ('radar' in items) throw new Error('写不进去');
      return set(items);
    });
    await expect(restoreManagerBackup(parsed.data)).rejects.toThrow('写不进去');
    spy.mockRestore();
    const after = await readManagerData();
    expect(after.profile).toEqual(before.profile);
    expect(after.packs).toEqual(before.packs);
    expect(after.radar).toEqual({ seen: {}, jobs: [] });
  });

  it('导入只写一次，不会写到一半只换掉一部分', async () => {
    const parsed = parseBackup(withRadar(radar));
    if (!parsed.ok) throw new Error(parsed.error);
    const spy = vi.spyOn(fakeBrowser.storage.local, 'set');
    await restoreManagerBackup(parsed.data);
    expect(spy.mock.calls.map(([items]) => Object.keys(items as object).sort())).toEqual([['packs', 'profile', 'radar']]);
    spy.mockRestore();
  });

  it('核对时说得出有多少新岗位；备份里没有雷达数据时这一项不出现', () => {
    const parsed = parseBackup(withRadar({ ...radar, dismissed: ['x'] }));
    expect(parsed.ok && summaryText(parsed.summary)).toContain('1 个新岗位、1 个不感兴趣的岗位');
    const old = parseBackup(v01);
    expect(old.ok && old.summary.radar).toBeUndefined();
    expect(summaryText(backupSummary({ profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] }, packs: [], radar }))).toBe('1 个新岗位');
  });
});

describe('损坏的开放题、面试准备包：整份拒绝，不等导入以后页面打不开', () => {
  const broken = (change: (data: { profile: { thoughts: unknown[] }; packs: { interviewPack?: { questions: Record<string, unknown>[] } }[] }) => void) => {
    const file = JSON.parse(v01); change(file.data); return parseBackup(JSON.stringify(file));
  };
  const thought = { id: 't1', lang: 'zh', topic: 'other', title: '虚构题目', text: '虚构答案' };
  it('开放题缺题目、主题不认识', () => {
    expect(broken(d => { d.profile.thoughts = [thought]; }).ok).toBe(true);
    for (const bad of [{ ...thought, title: undefined }, { ...thought, topic: 'nope' }, { ...thought, topic: 'toString' }]) {
      expect(broken(d => { d.profile.thoughts = [bad]; })).toEqual({ ok: false, error: '备份文件不完整：有开放题不完整' });
    }
  });
  it('改动清单、开放题回答里的文字坏了；后来加的几项没有也照样能导入', () => {
    const set = (extra: object) => broken(d => { Object.assign(d.packs[0]!, extra); });
    const change = { id: 'c1', before: '虚构原句', after: null, reason: '虚构理由' };
    const answer = { id: 'a1', question: '虚构题目', lang: 'zh', sentences: [], createdAt: '2026-12-13' };
    const list = (c: object) => ({ tailoring: { lang: 'zh', resumeImportedAt: '', createdAt: '', changes: [c] } });
    expect(set({ ...list(change), openAnswers: [answer] }).ok).toBe(true);
    expect(set({ ...list({ ...change, suggestions: ['补一个例子'] }), openAnswers: [{ ...answer, ask: '为什么？', userAddition: '因为' }] }).ok).toBe(true);
    expect(set({ ...list(change), openAnswers: [{ ...answer, notes: ['玩过虚构游戏'] }] }).ok).toBe(true);
    expect(set({ ...list(change), openAnswers: [{ ...answer, notes: [3] }] }).ok).toBe(false);
    expect(set(list({ ...change, suggestions: '不是列表' }))).toMatchObject({ ok: false, error: expect.stringContaining('改动清单不完整') });
    expect(set({ openAnswers: [{ ...answer, ask: 42 }] })).toMatchObject({ ok: false, error: expect.stringContaining('开放题回答不完整') });
  });
  it('面试题的几版回答坏了', () => {
    const set = (versions: unknown) => broken(d => { d.packs.find(p => p.interviewPack)!.interviewPack!.questions[0]!.versions = versions; });
    expect(set([{ experience: null, outline: [], answer: [] }]).ok).toBe(true);
    for (const bad of [[null], [{ experience: null, outline: [null], answer: [] }], 'x']) {
      expect(set(bad)).toMatchObject({ ok: false, error: expect.stringContaining('模拟面试题库不完整') });
    }
  });
});
