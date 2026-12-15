// 看板的数、进度记录、今日待办（v0.3 任务单 04）。拿一组已知岗位核对，日期都按本机时区拼。
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  addInterviewNote, dailyActivity, dayNumber, dayText, emptyTodos, funnelCounts, jobHistory, makeBackup, mondayOf, parseBackup, reachedStep, recordProgress, setGroup, sourceId,
  todayTodos, todosOn, waitingJobs, weeklyCounts, withFormDone, withInterviewPack, withoutProgress, withResumeStep, withTodoAdded, withTodoDone, withTodoMoved, withTodoSkipped, type InterviewPack, type Job, type TailoringResult,
} from '../../src/contracts';
import { readManagerData, restoreManagerBackup } from '../../src/entrypoints/manager/useManagerJobs';
import { emptyProfile, readJobs, readTodos, removeJob, restoreJob, updateJobs, updateTodos, writeJobs } from '../../src/storage';

/** 本机时间 → ISO */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const job = (id: string, more: Partial<Job> = {}): Job => ({
  id, company: `${id} 公司`, role: `${id} 岗位`, lang: 'zh', stage: 'collected', createdAt: at(2026, 12, 1),
  jd: { id: sourceId.jd(id), kind: 'jd', lang: 'zh', text: '虚构岗位描述', url: `https://example.com/${id}` }, interviewNotes: [], ...more,
});
const note = (id: string) => ({ id: sourceId.interviewNote(id, '1'), kind: 'interview_note' as const, lang: 'zh' as const, text: '虚构面经' });
const pack = (createdAt: string): InterviewPack => ({ lang: 'zh', questions: [], drillDowns: [], noteIds: [], createdAt });
const tailoring = (...decisions: (undefined | 'accept' | 'reject')[]): TailoringResult => ({
  lang: 'zh', resumeImportedAt: at(2026, 12, 1), createdAt: at(2026, 12, 2), perChange: true,
  changes: decisions.map((decision, i) => ({ id: `c${i}`, before: `原句${i}`, after: null, reason: '虚构理由', ...(decision ? { decision } : {}) })),
});

beforeEach(() => fakeBrowser.reset());

describe('进度记录', () => {
  it('换组、改完简历、填完网申、加面经、生成题库各记一笔；别的改动不记', () => {
    let now = job('a');
    const step = (change: (one: Job) => Job, time: string) => { now = recordProgress(now, change(now), time); };
    step(one => ({ ...one, company: '改了名字' }), at(2026, 12, 2));
    expect(now.log).toBeUndefined();
    step(one => withResumeStep(one, 'done'), at(2026, 12, 3));
    step(one => withFormDone(one, at(2026, 12, 4)), at(2026, 12, 4, 13));
    step(one => addInterviewNote(one, { text: '虚构面经全文' }, 'n1', at(2026, 12, 5)), at(2026, 12, 5, 13));
    step(one => withInterviewPack(one, { interviewPack: pack(at(2026, 12, 6)) }), at(2026, 12, 6, 13));
    expect(now.log).toEqual([
      { kind: 'resume', at: at(2026, 12, 3) },
      { kind: 'group', at: at(2026, 12, 4), from: 'todo', to: 'submitted' }, { kind: 'form', at: at(2026, 12, 4) },
      { kind: 'group', at: at(2026, 12, 5), from: 'submitted', to: 'interviewing' }, { kind: 'note', at: at(2026, 12, 5) },
      { kind: 'pack', at: at(2026, 12, 6) },
    ]);
  });

  it('旧岗位的日期快被盖掉时先记下来；查不出来的不编', () => {
    const old = job('a', { group: 'submitted', groupChangedAt: at(2026, 12, 3) });
    expect(jobHistory(old)).toEqual([{ kind: 'group', at: at(2026, 12, 3), to: 'submitted' }]);
    const moved = recordProgress(old, setGroup(old, 'interviewing', undefined, at(2026, 12, 9)));
    expect(reachedStep(moved)).toEqual({ level: 2, sentAt: at(2026, 12, 3) });
    expect(jobHistory(job('b', { stage: 'interviewing' }))).toEqual([]);
  });

  it('撤销只去掉那一次的记录，后来加的留着', () => {
    const before = job('a');
    const after = recordProgress(before, setGroup(before, 'submitted', undefined, at(2026, 12, 3)));
    expect(withoutProgress(after, before, after).log).toBeUndefined();
    const later = recordProgress(after, withResumeStep(after, 'done'), at(2026, 12, 4));
    expect(withoutProgress(later, before, after).log).toEqual([{ kind: 'resume', at: at(2026, 12, 4) }]);
  });

  it('存岗位时自动记；删掉再撤销，记录完整回来', async () => {
    await writeJobs([job('a'), job('b')]);
    await updateJobs(['a'], one => setGroup(one, 'submitted', undefined, at(2026, 12, 3)));
    const saved = await readJobs();
    expect(saved[0]!.log).toHaveLength(1); expect(saved[1]!.log).toBeUndefined();
    const removed = await removeJob('a');
    expect(funnelCounts(await readJobs())).toEqual({ total: 1, submitted: 0, interviewing: 0 });
    await restoreJob(removed!);
    expect(await readJobs()).toEqual(saved);
  });
});

describe('到过哪一步', () => {
  const ended = (from: Job) => recordProgress(from, setGroup(from, 'ended', 'rejected', at(2026, 12, 9)));
  it('投过又结束的算投过，没投就放弃的不算，移回待投递的不算', () => {
    const sent = recordProgress(job('a'), setGroup(job('a'), 'submitted', undefined, at(2026, 12, 3)));
    expect(reachedStep(ended(sent))).toEqual({ level: 1, sentAt: at(2026, 12, 3) });
    expect(reachedStep(ended(job('b')))).toEqual({ level: 0 });
    expect(reachedStep(recordProgress(sent, setGroup(sent, 'todo', undefined, at(2026, 12, 4))))).toEqual({ level: 0 });
  });
  it('面试过又结束的算面试；直接进面试的，投递日期查不出来就空着', () => {
    const talked = recordProgress(job('a'), setGroup(job('a'), 'interviewing', undefined, at(2026, 12, 5)));
    expect(reachedStep(ended(talked))).toEqual({ level: 2 });
  });
  it('旧的已结束岗位：点过「填完了」算投过，收过面经、拿到 offer 算面试过，都没有的不算', () => {
    const old = (more: Partial<Job>) => reachedStep(job('a', { group: 'ended', endReason: 'rejected', groupChangedAt: at(2026, 12, 9), ...more }));
    expect(old({ progress: { resume: 'done', formDoneAt: at(2026, 12, 2) } })).toEqual({ level: 1, sentAt: at(2026, 12, 2) });
    expect(old({ interviewNotes: [note('a')] }).level).toBe(2);
    expect(old({ endReason: 'offer' }).level).toBe(2);
    expect(old({}).level).toBe(0);
  });
});

describe('图上的数', () => {
  // 2027-01-06 是周三，本周从 2027-01-04 开始，上一周跨年
  const now = new Date(2027, 0, 6, 10);
  it('周一开始；跨周、跨年、夏令时都按本机日历天', () => {
    expect(dayText(mondayOf(dayNumber(now)!))).toBe('1/4');
    expect(dayText(mondayOf(dayNumber(new Date(2027, 0, 3, 23, 59))!))).toBe('12/28');
    expect(dayNumber(new Date(2027, 0, 1))! - dayNumber(new Date(2026, 11, 31, 23, 59))!).toBe(1);
    expect(dayNumber('不是日期')).toBeNull();
  });
  it('每周新增与投递：同一个岗位投递只算一次，超出 8 周的不算，日期坏掉的不算', () => {
    const sent = (id: string, created: string, time: string) => job(id, { createdAt: created, group: 'submitted', groupChangedAt: time, progress: { resume: 'done', formDoneAt: time } });
    const weeks = weeklyCounts([
      sent('a', at(2027, 1, 3, 23, 59), at(2027, 1, 4, 0, 1)), sent('b', at(2026, 12, 28, 0, 1), at(2026, 12, 31)),
      job('c', { createdAt: at(2027, 1, 4) }), job('d', { createdAt: at(2026, 11, 1) }), job('e', { createdAt: '坏日期' }),
    ], now);
    expect(weeks.map(week => [dayText(week.monday), week.got, week.sent])).toEqual([
      ['11/16', 0, 0], ['11/23', 0, 0], ['11/30', 0, 0], ['12/7', 0, 0], ['12/14', 0, 0], ['12/21', 0, 0], ['12/28', 2, 1], ['1/4', 1, 1],
    ]);
  });
  it('每日活动：收岗位算一件；一次操作引起的几笔算一件', () => {
    const base = job('a', { createdAt: at(2026, 12, 30) });
    const done = recordProgress(base, withFormDone(base, at(2027, 1, 2)));
    const days = dailyActivity([done, job('b', { createdAt: at(2027, 1, 2, 8) })]);
    expect([...days].map(([day, count]) => [dayText(day), count])).toEqual([['12/30', 1], ['1/2', 2]]);
  });
  it('等待回复：满 21 天的算久；没有日期的只算进总数', () => {
    const wait = (id: string, d: string | undefined) => job(id, { group: 'submitted', ...(d ? { groupChangedAt: d } : {}) });
    const result = waitingJobs([wait('a', at(2026, 12, 16, 23)), wait('b', at(2026, 12, 17, 1)), wait('c', undefined), job('d')], now);
    expect([result.total, result.late, result.rows.map(row => [row.job.id, row.days])]).toEqual([3, 1, [['b', 20], ['a', 21]]]);
  });
  it('0 个岗位：全是 0', () => {
    expect(funnelCounts([])).toEqual({ total: 0, submitted: 0, interviewing: 0 });
    expect(weeklyCounts([], now).every(week => !week.got && !week.sent)).toBe(true);
    expect(dailyActivity([]).size).toBe(0);
    expect(waitingJobs([], now)).toEqual({ total: 0, late: 0, rows: [] });
  });
});

describe('今日待办', () => {
  const today = '2026-12-15'; const now = at(2026, 12, 15);
  const ids = (jobs: Job[], state = emptyTodos(today), resumes = {}) => todayTodos(jobs, state, resumes, now).map(todo => todo.id);
  it('网申打开过、没填完', () => {
    expect(ids([job('a', { stage: 'applying', progress: { resume: 'done', applyOpenedAt: now } })])).toEqual(['fill:a']);
    expect(ids([job('a', { group: 'submitted', groupChangedAt: now, progress: { resume: 'done', applyOpenedAt: now, formDoneAt: now } })])).toEqual([]);
  });
  it('改动清单有没决定的；都决定了、点过改完了、简历换过对不上的都不算', () => {
    const one = (t: TailoringResult, resume: 'todo' | 'done' = 'todo') => job('a', { stage: 'applying', tailoring: t, progress: { resume, applyOpenedAt: undefined } });
    expect(ids([one(tailoring('accept', undefined))])).toEqual(['tailor:a']);
    expect(ids([one(tailoring('accept', 'reject'))])).toEqual([]);
    expect(ids([one(tailoring(undefined), 'done')])).toEqual(['go:a']);
    expect(ids([one(tailoring(undefined))], undefined, { zh: '换过的简历' })).toEqual([]);
  });
  it('简历改完、没填网申', () => {
    const [todo] = todayTodos([job('a', { stage: 'applying', progress: { resume: 'done' } })], emptyTodos(today), {}, now);
    expect(todo).toMatchObject({ id: 'go:a', title: 'a 公司', note: '简历已修改，网申待填写', action: { label: '填写网申', to: 'apply', jobId: 'a' } });
  });
  it('面试中没有面经；有面经没有题库', () => {
    expect(ids([job('a', { group: 'interviewing' }), job('b', { group: 'interviewing', interviewNotes: [note('b')] })])).toEqual(['note:a', 'pack:b']);
    expect(ids([job('b', { group: 'interviewing', interviewNotes: [note('b')], interviewPack: pack(now) })])).toEqual([]);
  });
  it('投递满 21 天没有变化：合成一条', () => {
    const late = (id: string, day: number) => job(id, { group: 'submitted', groupChangedAt: at(2026, 11, day) });
    expect(todayTodos([late('a', 24), late('b', 25)], emptyTodos(today), {}, now)).toMatchObject([{ id: 'late', title: 'a 公司', action: { to: 'job', jobId: 'a' } }]);
    expect(todayTodos([late('a', 24), late('b', 10)], emptyTodos(today), {}, now)).toMatchObject([{ title: 'a 公司等 2 个岗位', action: { to: 'submitted' } }]);
  });
  it('已结束的岗位一条都不出', () => {
    expect(ids([job('a', { group: 'ended', endReason: 'rejected', stage: 'applying', progress: { resume: 'done', applyOpenedAt: now }, tailoring: tailoring(undefined), interviewNotes: [note('a')] })])).toEqual([]);
  });
  it('打勾、跳过只管今天；手动添加的，打勾后第二天不再出现', () => {
    const jobs = [job('a', { group: 'interviewing' }), job('b', { group: 'interviewing', createdAt: at(2026, 11, 1) })];
    let state = withTodoAdded(withTodoAdded(emptyTodos(today), 'm1', '给推荐人回信'), 'm2', '买打印纸');
    state = withTodoSkipped(withTodoDone(withTodoDone(state, 'm1', true), 'note:a', true), 'note:b', true);
    expect(todayTodos(jobs, state, {}, now).map(todo => [todo.id, todo.done])).toEqual([['m2', false], ['m1', true], ['note:a', true]]);
    expect(ids(jobs, todosOn(state, '2026-12-16'))).toEqual(['m2', 'note:a', 'note:b']);
    expect(todosOn(state, today)).toBe(state);
  });
  it('拖动：往下放在目标后面，往上放在目标前面；新出来的排在后面', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(withTodoMoved(emptyTodos(today), list, 'a', 'd').order).toEqual(['b', 'c', 'd', 'a']);
    expect(withTodoMoved(emptyTodos(today), list, 'd', 'b').order).toEqual(['a', 'd', 'b', 'c']);
    expect(ids([job('x', { group: 'interviewing' }), job('y', { group: 'interviewing', createdAt: at(2026, 11, 1) })], { ...emptyTodos(today), order: ['note:y'] })).toEqual(['note:y', 'note:x']);
  });
});

describe('备份', () => {
  it('进度记录和待办导出再导入，内容一样', async () => {
    await writeJobs([job('a')]); await updateJobs(['a'], one => setGroup(one, 'submitted'));
    await updateTodos('2026-12-15', state => withTodoAdded(state, 'm1', '给推荐人回信'));
    const [jobs, todos] = [await readJobs(), await readTodos()];
    const parsed = parseBackup(JSON.stringify(makeBackup(await readManagerData())));
    if (!parsed.ok) throw new Error(parsed.error);
    fakeBrowser.reset(); await restoreManagerBackup(parsed.data);
    expect(await readJobs()).toEqual(jobs); expect(await readTodos()).toEqual(todos);
  });
  it('没有待办的旧备份：本机的待办留着', async () => {
    await updateTodos('2026-12-15', state => withTodoAdded(state, 'm1', '给推荐人回信'));
    await restoreManagerBackup({ profile: emptyProfile(), packs: [], settings: { apiKey: null } });
    expect((await readTodos())?.manual).toHaveLength(1);
  });
  it('记录或待办坏了，整份拒绝', () => {
    const make = (packs: unknown[], todos?: unknown) => parseBackup(JSON.stringify(makeBackup({ profile: emptyProfile(), packs: packs as Job[], settings: { apiKey: null }, ...(todos ? { todos: todos as never } : {}) })));
    expect(make([{ ...job('a'), log: [{ kind: 'group', at: at(2026, 12, 1), to: '乱写' }] }])).toMatchObject({ ok: false, error: expect.stringContaining('进度记录') });
    expect(make([], { day: '2026-12-15', done: 'x' })).toMatchObject({ ok: false, error: expect.stringContaining('今日待办') });
  });
});
