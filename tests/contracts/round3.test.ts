// 第 3 轮交接单（2026-11-22 产品负责人定，docs/product.md 第 3、4、5 节）：
// 「我的投递」四组（自动往前走、手动换组、旧数据怎么读）、列表计算、管理页网址、
// 每条改动的决定（采用 / 不采用 / 自己改，旧清单的读法）、完整文本只套用采用的、填网申优先用改后句。
// 简历内容全部虚构。
import { describe, expect, it } from 'vitest';
import { isLate, type JobGroup,
  type Job,
  type FocusedField,
  type MatchSummary,
  type Profile,
  type SourcedSentence,
  type TailoringChange,
  type TailoringResult,
  advanceGroup,
  jobStatusText,
  changeDecision,
  changeHasBlank,
  decidedResumeText,
  decisionCounts,
  filterJobs,
  groupCounts,
  groupOf,
  groupText,
  managerHash,
  nextUp,
  parseManagerHash,
  sameCompanyCount,
  setChangeDecision,
  setGroup,
  suggestFill,
  tailoringStale,
  visibleChanges,
  withApplyStarted,
  withFormDone,
  withResumeStep,
  withTailoredText,
  withTailoring,
} from '../../src/contracts';

const NOW = '2026-11-22T10:00:00.000Z';
const score = (n: number) => ({ version: 2, dimensions: [{ score: n }] }) as unknown as MatchSummary;
let seq = 0;
const job = (over: Partial<Job> = {}): Job => ({
  id: `p${seq++}`, company: '青禾数据', role: '数据分析实习生', lang: 'zh',
  jd: { id: 'jd:x', kind: 'jd', lang: 'zh', text: '岗位描述' },
  interviewNotes: [], stage: 'collected', createdAt: '2026-11-01T00:00:00.000Z',
  ...over,
});
const note = { id: 'interview_note:1', kind: 'interview_note' as const, lang: 'zh' as const, text: '一面问了 SQL' };

describe('四组：旧数据怎么读', () => {
  it('没有 group 的旧岗位按已有记录推', () => {
    expect(groupOf(job())).toBe('todo');
    expect(groupOf(job({ stage: 'applying', progress: { resume: 'done', applyOpenedAt: NOW } }))).toBe('todo');
    expect(groupOf(job({ stage: 'applying', progress: { resume: 'done', formDoneAt: NOW } }))).toBe('submitted');
    expect(groupOf(job({ stage: 'interviewing' }))).toBe('interviewing');
    expect(groupOf(job({ interviewNotes: [note] }))).toBe('interviewing');
  });
  it('存了 group 就以它为准（手动换回去的不会被推回来）', () => {
    expect(groupOf(job({ group: 'todo', progress: { resume: 'done', formDoneAt: NOW } }))).toBe('todo');
  });
});

describe('四组：自动往前走、手动换组', () => {
  it('点「填完了」：记时间，进已投递', () => {
    const p = withFormDone(job({ stage: 'applying', progress: { resume: 'done' } }), NOW);
    expect(p.progress?.formDoneAt).toBe(NOW);
    expect(groupOf(p)).toBe('submitted');
    expect(p.groupChangedAt).toBe(NOW);
  });
  it('拿到面试了：进面试中', () => {
    expect(groupOf(advanceGroup(job({ group: 'submitted' }), 'interviewing', NOW))).toBe('interviewing');
  });
  it('只往前不往回；已结束的不动；没变化时原样返回', () => {
    const interviewing = job({ group: 'interviewing' });
    expect(advanceGroup(interviewing, 'submitted', NOW)).toBe(interviewing);
    const ended = job({ group: 'ended', endReason: 'rejected' });
    expect(advanceGroup(ended, 'interviewing', NOW)).toBe(ended);
    expect(withFormDone(ended, NOW).group).toBe('ended');
  });
  it('手动：任何一组都能选，可以往回；已结束必须带原因，换走时清掉原因', () => {
    const p = job({ group: 'submitted' });
    expect(groupOf(setGroup(p, 'todo', undefined, NOW))).toBe('todo');
    expect(() => setGroup(p, 'ended')).toThrow('原因');
    const ended = setGroup(p, 'ended', 'offer', NOW);
    expect(ended).toEqual(expect.objectContaining({ group: 'ended', endReason: 'offer', groupChangedAt: NOW }));
    expect(groupText(ended)).toBe('已结束 · 拿到 offer');
    expect('endReason' in setGroup(ended, 'interviewing', undefined, NOW)).toBe(false);
  });
  it('手动换组不动 stage（不顺带解锁后面几步）', () => {
    expect(setGroup(job(), 'submitted', undefined, NOW).stage).toBe('collected');
  });
});

describe('列表', () => {
  const a = job({ company: 'Alpha AI', role: '算法实习生', createdAt: '2026-11-03T00:00:00Z', match: score(70) });
  const b = job({ company: 'alpha ai ', role: '数据实习生', createdAt: '2026-11-05T00:00:00Z', match: score(90), group: 'submitted' });
  const c = job({ company: '东川科技', role: '产品实习生', createdAt: '2026-11-04T00:00:00Z' });
  const d = job({ company: '南山云', role: '算法工程师', createdAt: '2026-11-02T00:00:00Z', group: 'ended', endReason: 'rejected', match: score(50) });
  const all = [a, b, c, d];

  it('四组计数', () => {
    expect(groupCounts(all)).toEqual({ todo: 2, submitted: 1, interviewing: 0, ended: 1 });
  });
  it('搜索公司名和岗位名，不分大小写；可以只看一组', () => {
    expect(filterJobs(all, { query: '  ALPHA ' }).map((p) => p.id)).toEqual([b.id, a.id]);
    expect(filterJobs(all, { query: '算法' }).map((p) => p.id)).toEqual([a.id, d.id]);
    expect(filterJobs(all, { group: 'todo' }).map((p) => p.id)).toEqual([c.id, a.id]);
  });
  it('排序：默认最近收的在前；按分数时没分数的排最后', () => {
    expect(filterJobs(all).map((p) => p.id)).toEqual([b.id, c.id, a.id, d.id]);
    expect(filterJobs(all, { sort: 'score' }).map((p) => p.id)).toEqual([b.id, a.id, d.id, c.id]);
  });
  it('排序：等得久的在前。已投递从投出去算，其余从换组或收进来算', () => {
    const old = job({ createdAt: '2026-11-01T00:00:00Z', group: 'submitted', groupChangedAt: '2026-11-10T00:00:00Z', progress: { resume: 'done', formDoneAt: '2026-11-09T00:00:00Z' } });
    const moved = job({ createdAt: '2026-10-01T00:00:00Z', group: 'submitted', groupChangedAt: '2026-11-12T00:00:00Z' });
    const fresh = job({ createdAt: '2026-11-08T00:00:00Z' });
    expect(filterJobs([moved, old, fresh], { sort: 'waiting' }).map((p) => p.id)).toEqual([fresh.id, old.id, moved.id]);
  });
  it('投出去以后又换过组的，从最近那次算', () => {
    const job = { group: 'submitted' as const, stage: 'applying' as const, interviewNotes: [], progress: { resume: 'done' as const, formDoneAt: '2026-11-01T09:00:00' }, groupChangedAt: '2026-12-14T09:00:00' };
    expect(isLate(job, '2026-12-15T09:00:00')).toBe(false);
    expect(isLate(job, '2027-01-04T09:00:00')).toBe(true);
  });

  it('投出去满 21 天才算久，别的组不算', () => {
    const at = (day: string, group: JobGroup = 'submitted') => job({ group, groupChangedAt: `2026-11-${day}T09:00:00` });
    expect(isLate(at('02'), '2026-11-22T10:00:00')).toBe(false);
    expect(isLate(at('01'), '2026-11-22T08:00:00')).toBe(true);
    expect(isLate(at('01', 'interviewing'), '2026-11-22T10:00:00')).toBe(false);
  });
  it('这家共 N 个：公司名去空格、不分大小写', () => {
    expect(sameCompanyCount(all, a)).toBe(2);
    expect(sameCompanyCount(all, c)).toBe(1);
  });
  it('接着做：两个离投出去最近的 + 一场面经最少的面试', () => {
    const near = job({ stage: 'applying', progress: { resume: 'done', applyOpenedAt: NOW } });
    const mid = job({ stage: 'applying', progress: { resume: 'skipped' }, match: score(80) });
    const far = job({ stage: 'applying', progress: { resume: 'todo' } });
    const notApplied = job();
    const iv1 = job({ group: 'interviewing', interviewNotes: [note, note] });
    const iv2 = job({ group: 'interviewing', interviewNotes: [note] });
    expect(nextUp([far, notApplied, mid, iv1, near, iv2]).map((p) => p.id)).toEqual([near.id, mid.id, iv2.id]);
    expect(nextUp([notApplied])).toEqual([]);
  });
});

describe('管理页网址', () => {
  it.each([
    [{ page: 'jobs' } as const, '#jobs'],
    [{ page: 'jobs', group: 'ended' } as const, '#jobs/ended'],
    [{ page: 'job', jobId: 'p 1/2' } as const, '#job/p%201%2F2'],
    [{ page: 'tailor', jobId: 'p7' } as const, '#tailor/p7'],
    [{ page: 'key' } as const, '#key'],
  ])('%j ⇄ %s', (route, hash) => {
    expect(managerHash(route)).toBe(hash);
    expect(parseManagerHash(hash)).toEqual(route);
  });
  it('认不出来返回 null', () => {
    expect(parseManagerHash('')).toBeNull();
    expect(parseManagerHash('#jobs/nope')).toBeNull();
    expect(parseManagerHash('#tailor/')).toBeNull();
    expect(parseManagerHash('#packs')).toBeNull();
  });
});

// ---------- 改动清单 ----------

const sentence = (id: string, text: string): SourcedSentence => ({
  id, text, kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: text }], placeholder: null,
});
const resume = '陈可\n参与推荐模型训练，使用 PyTorch。\n负责周报整理。\n熟悉 Excel。';
const changes = (): TailoringChange[] => [
  { id: 'c1', before: '参与推荐模型训练，使用 PyTorch。', after: sentence('tailor:c1', '参与推荐模型训练（PyTorch）。'), reason: '' },
  { id: 'c2', before: '负责周报整理。', after: null, reason: '和岗位无关' },
  { id: 'c3', before: '熟悉 Excel。', after: sentence('tailor:c3', '熟悉 Excel 数据透视。'), reason: '' },
];
const tailoring = (over: Partial<TailoringResult> = {}): TailoringResult => ({
  lang: 'zh', resumeImportedAt: 'r1', changes: changes(), createdAt: NOW, ...over,
});

describe('旧清单（2026-11-22 前生成，没有 perChange）', () => {
  it('点过「改完了」：整份当全部采用；手改过的算自己改', () => {
    const t = tailoring();
    t.changes[2]!.userText = '熟练使用 Excel。';
    const p = job({ tailoring: t, progress: { resume: 'done' } });
    expect(t.changes.map((c) => changeDecision(p, c))).toEqual(['accept', 'accept', 'edit']);
    expect(decidedResumeText(resume, p)).toBe('陈可\n参与推荐模型训练（PyTorch）。\n熟练使用 Excel。');
  });
  it('生成了但没点「改完了」：当没决定，完整文本就是原简历', () => {
    const p = job({ tailoring: tailoring(), progress: { resume: 'todo' } });
    expect(p.tailoring!.changes.map((c) => changeDecision(p, c))).toEqual([null, null, null]);
    expect(decidedResumeText(resume, p)).toBe(resume);
    const skipped = job({ tailoring: tailoring(), progress: { resume: 'skipped' } });
    expect(changeDecision(skipped, skipped.tailoring!.changes[0]!)).toBeNull();
  });
  it('在旧清单上改一条：其余按旧规则读出来的决定先写下来，再改这一条', () => {
    const p = job({ tailoring: tailoring(), progress: { resume: 'done' } });
    const next = setChangeDecision(p, 'c2', 'reject');
    expect(next.tailoring!.perChange).toBe(true);
    expect(next.tailoring!.changes.map((c) => c.decision)).toEqual(['accept', 'reject', 'accept']);
    expect(p.tailoring!.perChange).toBeUndefined(); // 原对象不动
  });
});

describe('新清单：每条自己定', () => {
  const fresh = () => withTailoring(job({ stage: 'applying', progress: { resume: 'todo' } }), { tailoring: tailoring() });

  it('withTailoring 标 perChange，换掉旧清单', () => {
    const next = withTailoring(job({ tailoring: { ...tailoring(), changes: [] } }), { tailoring: tailoring() });
    expect(next.tailoring).toEqual({ ...tailoring(), perChange: true });
  });
  it('点「改完了」不会把新清单变成全部采用', () => {
    const p = withResumeStep(fresh(), 'done');
    expect(changeDecision(p, p.tailoring!.changes[0]!)).toBeNull();
  });
  it('采用 / 不采用 / 自己改，再点一次撤回；完整文本只套用采用的和自己改的', () => {
    let p = fresh();
    p = setChangeDecision(p, 'c1', 'accept');
    p = setChangeDecision(p, 'c2', 'reject');
    p = setChangeDecision(p, 'c3', 'edit', '熟练使用 Excel。');
    expect(decidedResumeText(resume, p)).toBe('陈可\n参与推荐模型训练（PyTorch）。\n负责周报整理。\n熟练使用 Excel。');
    expect(decisionCounts(p)).toEqual({ accepted: 2, rejected: 1, undecided: 0 });
    p = setChangeDecision(p, 'c3', null);
    expect(changeDecision(p, p.tailoring!.changes[2]!)).toBeNull();
    expect(p.tailoring!.changes[2]!.userText).toBe('熟练使用 Excel。'); // 撤回后文字留着，下次「自己改」预先填好
    expect(decidedResumeText(resume, p)).toContain('熟悉 Excel。');
  });
  it('建议删掉的那条采用了就删掉，不留空行', () => {
    const p = setChangeDecision(fresh(), 'c2', 'accept');
    expect(decidedResumeText(resume, p)).toBe('陈可\n参与推荐模型训练，使用 PyTorch。\n熟悉 Excel。');
  });
  it('「自己改」必须带文字', () => {
    expect(() => setChangeDecision(fresh(), 'c1', 'edit')).toThrow();
  });
});

const unfilled = () => {
  const base = tailoring();
  const [first, ...rest] = base.changes;
  return { ...base, changes: [{ ...first!, after: { ...first!.after!, text: '参与推荐模型训练，提升【填：多少】。' } }, ...rest] };
};

it('用进简历的改动里还有没补的【填：……】：没决定、不采用、补上了都不算', () => {
  const p = withTailoring(job(), { tailoring: unfilled() });
  const has = (next: Job) => changeHasBlank(next, next.tailoring!.changes[0]!);
  expect(has(p)).toBe(false);
  expect(has(setChangeDecision(p, 'c1', 'reject'))).toBe(false);
  expect(has(setChangeDecision(p, 'c1', 'accept'))).toBe(true);
  expect(has(setChangeDecision(p, 'c1', 'edit', '提升【填:多少】。'))).toBe(true);
  expect(has(setChangeDecision(p, 'c1', 'edit', '参与推荐模型训练。'))).toBe(false);
});

describe('简历换过', () => {
  it('importedAt 对不上就是换过；原句找不到的拿掉，不算进计数', () => {
    const p = job({ tailoring: tailoring({ perChange: true }) });
    expect(tailoringStale(p.tailoring!, { importedAt: 'r1' })).toBe(false);
    expect(tailoringStale(p.tailoring!, { importedAt: 'r2' })).toBe(true);
    const newResume = '陈可\n负责周报整理。\n熟悉 Excel。';
    expect(visibleChanges(p.tailoring!, newResume).map((c) => c.id)).toEqual(['c2', 'c3']);
    expect(decisionCounts(p, newResume)).toEqual({ accepted: 0, rejected: 0, undecided: 2 });
  });
});

describe('管理页点「改简历」= 点了「我要投」', () => {
  it('collected → applying；已经点过的原样返回', () => {
    expect(withApplyStarted(job()).stage).toBe('applying');
    expect(withApplyStarted(job()).progress).toEqual({ resume: 'todo' });
    const applied = job({ stage: 'applying' });
    expect(withApplyStarted(applied)).toBe(applied);
  });
});

// ---------- 填网申优先用改后句 ----------

describe('填网申：采用了的句子给改后句', () => {
  const profile: Profile = {
    resumes: {}, thoughts: [], deepNotes: [], formInfo: {},
    fields: [
      { id: 'zh.experience.0.description', section: 'experience', index: 0, key: 'description', lang: 'zh', value: '搭建每周交易额报表。参与推荐模型训练，使用 PyTorch。', quote: '' },
      { id: 'en.experience.0.description', section: 'experience', index: 0, key: 'description', lang: 'en', value: 'Built weekly reports.', quote: '' },
      { id: 'zh.skill.0.skills', section: 'skill', index: 0, key: 'skills', lang: 'zh', value: '熟悉 Excel。', quote: '' },
    ],
  };
  const field = (label: string): FocusedField => ({
    url: 'https://jobs.example.com/apply', fieldToken: 't', label, placeholder: '', name: '', tag: 'textarea',
    inputType: null, maxLength: null, options: null,
  });
  const decided = () => {
    let p = withTailoring(job(), { tailoring: tailoring() });
    p = setChangeDecision(p, 'c1', 'accept');
    p = setChangeDecision(p, 'c3', 'reject');
    return p;
  };

  it('字段里出现了采用的原句：换成改后句，标 tailored，留着原文', () => {
    const out = suggestFill(field('工作内容'), { profile, lang: 'zh', job: decided() });
    expect(out[0]).toEqual(expect.objectContaining({
      value: '搭建每周交易额报表。参与推荐模型训练（PyTorch）。', tailored: true,
      original: '搭建每周交易额报表。参与推荐模型训练，使用 PyTorch。',
    }));
  });
  it('不采用、没决定的不换', () => {
    const out = suggestFill(field('专业技能'), { profile, lang: 'zh', job: decided() });
    expect(out[0]).toEqual(expect.objectContaining({ value: '熟悉 Excel。' }));
    expect(out[0]!.tailored).toBeUndefined();
  });
  it('旧清单读成「采用」但改后句还留着【填】：不换；以前被诚实检查拦下的照常换', () => {
    const legacy = job({ tailoring: unfilled(), progress: { resume: 'done' } });
    expect(suggestFill(field('工作内容'), { profile, lang: 'zh', job: legacy })[0]!.tailored).toBeUndefined();
    const flagged = { ...legacy, tailoring: tailoring(), findings: [{ sentenceId: 'tailor:c1', layer: 3, type: 'role_upgrade', reason: 'x' }], confirmedFindings: [] };
    expect(suggestFill(field('工作内容'), { profile, lang: 'zh', job: flagged })[0]!.tailored).toBe(true);
  });
  it('语言和清单不一致的字段不换；没有清单原样返回', () => {
    const cands = [{ label: 'x', value: 'Built weekly reports.', from: 'field' as const, refId: 'en.experience.0.description', blocked: false }];
    expect(withTailoredText(cands, profile, decided())).toEqual(cands);
    expect(withTailoredText(cands, profile, undefined)).toEqual(cands);
  });
});

describe('jobStatusText（列表上的进度那句话，两边共用）', () => {
  const base = { stage: 'collected' as const, interviewNotes: [] as Job['interviewNotes'] };
  const now = '2026-11-22T12:00:00';
  it('待投递按停在哪一步', () => {
    expect(jobStatusText({ ...base }, now)).toBe('未开始');
    expect(jobStatusText({ ...base, stage: 'applying', progress: { resume: 'todo' } }, now)).toBe('待改简历');
    expect(jobStatusText({ ...base, stage: 'applying', progress: { resume: 'done' } }, now)).toBe('简历已修改');
    expect(jobStatusText({ ...base, stage: 'applying', progress: { resume: 'done', applyOpenedAt: '2026-11-21T10:00:00' } }, now)).toBe('网申未完成');
  });
  it('已投递写投了几天（按日历天）', () => {
    expect(jobStatusText({ ...base, stage: 'applying', progress: { resume: 'done', formDoneAt: '2026-11-22T08:00:00' } }, now)).toBe('已投第 1 天');
    expect(jobStatusText({ ...base, stage: 'applying', progress: { resume: 'done', formDoneAt: '2026-11-20T23:00:00' } }, now)).toBe('已投第 3 天');
    expect(jobStatusText({ ...base, group: 'submitted' }, now)).toBe('等待回复');
    expect(jobStatusText({ ...base, group: 'submitted', groupChangedAt: '2026-11-21T09:00:00' }, now)).toBe('已投第 2 天');
  });
  it('面试中写面经篇数，已结束写原因', () => {
    expect(jobStatusText({ ...base, group: 'interviewing' }, now)).toBe('未添加面经');
    expect(jobStatusText({ ...base, group: 'interviewing', interviewNotes: [{ id: 'n', kind: 'interview_note', lang: 'zh', text: '面经' }] as Job['interviewNotes'] }, now)).toBe('已添加 1 篇面经');
    expect(jobStatusText({ ...base, group: 'ended', endReason: 'offer' }, now)).toBe('拿到 offer');
    expect(jobStatusText({ ...base, group: 'ended' }, now)).toBe('已结束');
  });
});
