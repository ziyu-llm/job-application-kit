// 第 3 轮交接单（2026-11-22 产品负责人定，docs/product.md 第 3、4、5 节）：
// 「我的投递」四组（自动往前走、手动换组、旧数据怎么读）、列表计算、管理页网址、
// 每条改动的决定（采用 / 不采用 / 自己改，旧清单的读法）、完整文本只套用采用的、填网申优先用改后句。
// 简历内容全部虚构。
import { describe, expect, it } from 'vitest';
import {
  type CheckFinding,
  type CompanyPack,
  type FocusedField,
  type MatchSummary,
  type Profile,
  type SourcedSentence,
  type TailoringChange,
  type TailoringResult,
  advanceGroup,
  packStatusText,
  canAccept,
  canCopyDecidedText,
  changeDecision,
  changeNeedsAction,
  decidedResumeText,
  decisionCounts,
  filterPacks,
  findingKey,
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
const pack = (over: Partial<CompanyPack> = {}): CompanyPack => ({
  id: `p${seq++}`, company: '青禾数据', role: '数据分析实习生', lang: 'zh',
  jd: { id: 'jd:x', kind: 'jd', lang: 'zh', text: '岗位描述' },
  interviewNotes: [], stage: 'collected', createdAt: '2026-11-01T00:00:00.000Z', findings: [], confirmedFindings: [],
  ...over,
});
const note = { id: 'interview_note:1', kind: 'interview_note' as const, lang: 'zh' as const, text: '一面问了 SQL' };

describe('四组：旧数据怎么读', () => {
  it('没有 group 的旧岗位按已有记录推', () => {
    expect(groupOf(pack())).toBe('todo');
    expect(groupOf(pack({ stage: 'applying', progress: { resume: 'done', applyOpenedAt: NOW } }))).toBe('todo');
    expect(groupOf(pack({ stage: 'applying', progress: { resume: 'done', formDoneAt: NOW } }))).toBe('submitted');
    expect(groupOf(pack({ stage: 'interviewing' }))).toBe('interviewing');
    expect(groupOf(pack({ interviewNotes: [note] }))).toBe('interviewing');
  });
  it('存了 group 就以它为准（手动换回去的不会被推回来）', () => {
    expect(groupOf(pack({ group: 'todo', progress: { resume: 'done', formDoneAt: NOW } }))).toBe('todo');
  });
});

describe('四组：自动往前走、手动换组', () => {
  it('点「填完了」：记时间，进已投递', () => {
    const p = withFormDone(pack({ stage: 'applying', progress: { resume: 'done' } }), NOW);
    expect(p.progress?.formDoneAt).toBe(NOW);
    expect(groupOf(p)).toBe('submitted');
    expect(p.groupChangedAt).toBe(NOW);
  });
  it('拿到面试了：进面试中', () => {
    expect(groupOf(advanceGroup(pack({ group: 'submitted' }), 'interviewing', NOW))).toBe('interviewing');
  });
  it('只往前不往回；已结束的不动；没变化时原样返回', () => {
    const interviewing = pack({ group: 'interviewing' });
    expect(advanceGroup(interviewing, 'submitted', NOW)).toBe(interviewing);
    const ended = pack({ group: 'ended', endReason: 'rejected' });
    expect(advanceGroup(ended, 'interviewing', NOW)).toBe(ended);
    expect(withFormDone(ended, NOW).group).toBe('ended');
  });
  it('手动：任何一组都能选，可以往回；已结束必须带原因，换走时清掉原因', () => {
    const p = pack({ group: 'submitted' });
    expect(groupOf(setGroup(p, 'todo', undefined, NOW))).toBe('todo');
    expect(() => setGroup(p, 'ended')).toThrow('原因');
    const ended = setGroup(p, 'ended', 'offer', NOW);
    expect(ended).toEqual(expect.objectContaining({ group: 'ended', endReason: 'offer', groupChangedAt: NOW }));
    expect(groupText(ended)).toBe('已结束 · 拿到 offer');
    expect('endReason' in setGroup(ended, 'interviewing', undefined, NOW)).toBe(false);
  });
  it('手动换组不动 stage（不顺带解锁后面几步）', () => {
    expect(setGroup(pack(), 'submitted', undefined, NOW).stage).toBe('collected');
  });
});

describe('列表', () => {
  const a = pack({ company: 'Alpha AI', role: '算法实习生', createdAt: '2026-11-03T00:00:00Z', match: score(70) });
  const b = pack({ company: 'alpha ai ', role: '数据实习生', createdAt: '2026-11-05T00:00:00Z', match: score(90), group: 'submitted' });
  const c = pack({ company: '东川科技', role: '产品实习生', createdAt: '2026-11-04T00:00:00Z' });
  const d = pack({ company: '南山云', role: '算法工程师', createdAt: '2026-11-02T00:00:00Z', group: 'ended', endReason: 'rejected', match: score(50) });
  const all = [a, b, c, d];

  it('四组计数', () => {
    expect(groupCounts(all)).toEqual({ todo: 2, submitted: 1, interviewing: 0, ended: 1 });
  });
  it('搜索公司名和岗位名，不分大小写；可以只看一组', () => {
    expect(filterPacks(all, { query: '  ALPHA ' }).map((p) => p.id)).toEqual([b.id, a.id]);
    expect(filterPacks(all, { query: '算法' }).map((p) => p.id)).toEqual([a.id, d.id]);
    expect(filterPacks(all, { group: 'todo' }).map((p) => p.id)).toEqual([c.id, a.id]);
  });
  it('排序：默认最近收的在前；按分数时没分数的排最后', () => {
    expect(filterPacks(all).map((p) => p.id)).toEqual([b.id, c.id, a.id, d.id]);
    expect(filterPacks(all, { sort: 'score' }).map((p) => p.id)).toEqual([b.id, a.id, d.id, c.id]);
  });
  it('这家共 N 个：公司名去空格、不分大小写', () => {
    expect(sameCompanyCount(all, a)).toBe(2);
    expect(sameCompanyCount(all, c)).toBe(1);
  });
  it('接着做：两个离投出去最近的 + 一场面经最少的面试', () => {
    const near = pack({ stage: 'applying', progress: { resume: 'done', applyOpenedAt: NOW } });
    const mid = pack({ stage: 'applying', progress: { resume: 'skipped' }, match: score(80) });
    const far = pack({ stage: 'applying', progress: { resume: 'todo' } });
    const notApplied = pack();
    const iv1 = pack({ group: 'interviewing', interviewNotes: [note, note] });
    const iv2 = pack({ group: 'interviewing', interviewNotes: [note] });
    expect(nextUp([far, notApplied, mid, iv1, near, iv2]).map((p) => p.id)).toEqual([near.id, mid.id, iv2.id]);
    expect(nextUp([notApplied])).toEqual([]);
  });
});

describe('管理页网址', () => {
  it.each([
    [{ page: 'jobs' } as const, '#jobs'],
    [{ page: 'jobs', group: 'ended' } as const, '#jobs/ended'],
    [{ page: 'job', packId: 'p 1/2' } as const, '#job/p%201%2F2'],
    [{ page: 'tailor', packId: 'p7' } as const, '#tailor/p7'],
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
const finding = (sentenceId: string): CheckFinding => ({ sentenceId, layer: 3, type: 'role_upgrade', reason: 'x' });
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
    const p = pack({ tailoring: t, progress: { resume: 'done' } });
    expect(t.changes.map((c) => changeDecision(p, c))).toEqual(['accept', 'accept', 'edit']);
    expect(decidedResumeText(resume, p)).toBe('陈可\n参与推荐模型训练（PyTorch）。\n熟练使用 Excel。');
  });
  it('生成了但没点「改完了」：当没决定，完整文本就是原简历', () => {
    const p = pack({ tailoring: tailoring(), progress: { resume: 'todo' } });
    expect(p.tailoring!.changes.map((c) => changeDecision(p, c))).toEqual([null, null, null]);
    expect(decidedResumeText(resume, p)).toBe(resume);
    const skipped = pack({ tailoring: tailoring(), progress: { resume: 'skipped' } });
    expect(changeDecision(skipped, skipped.tailoring!.changes[0]!)).toBeNull();
  });
  it('在旧清单上改一条：其余按旧规则读出来的决定先写下来，再改这一条', () => {
    const p = pack({ tailoring: tailoring(), progress: { resume: 'done' } });
    const next = setChangeDecision(p, 'c2', 'reject');
    expect(next.tailoring!.perChange).toBe(true);
    expect(next.tailoring!.changes.map((c) => c.decision)).toEqual(['accept', 'reject', 'accept']);
    expect(p.tailoring!.perChange).toBeUndefined(); // 原对象不动
  });
});

describe('新清单：每条自己定', () => {
  const fresh = () => withTailoring(pack({ stage: 'applying', progress: { resume: 'todo' } }), { tailoring: tailoring(), findings: [] });

  it('withTailoring 标 perChange，换掉旧清单的 findings 和确认记录，别的 findings 留着', () => {
    const old = pack({
      findings: [finding('tailor:c1'), finding('answer:a1:0')],
      confirmedFindings: [findingKey(finding('tailor:c1')), findingKey(finding('answer:a1:0'))],
    });
    const next = withTailoring(old, { tailoring: tailoring(), findings: [finding('tailor:c3')] });
    expect(next.tailoring!.perChange).toBe(true);
    expect(next.findings.map((f) => f.sentenceId)).toEqual(['answer:a1:0', 'tailor:c3']);
    expect(next.confirmedFindings).toEqual([findingKey(finding('answer:a1:0'))]);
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

describe('被拦下的句子要先处理', () => {
  const blocked = () => withTailoring(pack(), { tailoring: tailoring(), findings: [finding('tailor:c1')] });

  it('没决定也算没处理：不能复制完整文本；也不能直接采用', () => {
    const p = blocked();
    const c1 = p.tailoring!.changes[0]!;
    expect(changeNeedsAction(p, c1)).toBe(true);
    expect(canAccept(p, c1)).toBe(false);
    expect(canCopyDecidedText(p)).toBe(false);
  });
  it('不采用或自己改就算处理了', () => {
    expect(canCopyDecidedText(setChangeDecision(blocked(), 'c1', 'reject'))).toBe(true);
    expect(canCopyDecidedText(setChangeDecision(blocked(), 'c1', 'edit', '参与推荐模型训练。'))).toBe(true);
  });
  it('确认放行以后才能采用', () => {
    const p = { ...blocked(), confirmedFindings: [findingKey(finding('tailor:c1'))] };
    expect(canAccept(p, p.tailoring!.changes[0]!)).toBe(true);
    expect(canCopyDecidedText(setChangeDecision(p, 'c1', 'accept'))).toBe(true);
  });
  it('建议删掉的那条没有改后句，不会被拦', () => {
    const p = blocked();
    expect(changeNeedsAction(p, p.tailoring!.changes[1]!)).toBe(false);
  });
});

describe('简历换过', () => {
  it('importedAt 对不上就是换过；原句找不到的拿掉，不算进计数', () => {
    const p = pack({ tailoring: tailoring({ perChange: true }) });
    expect(tailoringStale(p.tailoring!, { importedAt: 'r1' })).toBe(false);
    expect(tailoringStale(p.tailoring!, { importedAt: 'r2' })).toBe(true);
    const newResume = '陈可\n负责周报整理。\n熟悉 Excel。';
    expect(visibleChanges(p.tailoring!, newResume).map((c) => c.id)).toEqual(['c2', 'c3']);
    expect(decisionCounts(p, newResume)).toEqual({ accepted: 0, rejected: 0, undecided: 2 });
  });
});

describe('管理页点「改简历」= 点了「我要投」', () => {
  it('collected → applying；已经点过的原样返回', () => {
    expect(withApplyStarted(pack()).stage).toBe('applying');
    expect(withApplyStarted(pack()).progress).toEqual({ resume: 'todo' });
    const applied = pack({ stage: 'applying' });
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
    let p = withTailoring(pack(), { tailoring: tailoring(), findings: [] });
    p = setChangeDecision(p, 'c1', 'accept');
    p = setChangeDecision(p, 'c3', 'reject');
    return p;
  };

  it('字段里出现了采用的原句：换成改后句，标 tailored，留着原文', () => {
    const out = suggestFill(field('工作内容'), { profile, lang: 'zh', pack: decided() });
    expect(out[0]).toEqual(expect.objectContaining({
      value: '搭建每周交易额报表。参与推荐模型训练（PyTorch）。', tailored: true,
      original: '搭建每周交易额报表。参与推荐模型训练，使用 PyTorch。',
    }));
  });
  it('不采用、没决定的不换', () => {
    const out = suggestFill(field('专业技能'), { profile, lang: 'zh', pack: decided() });
    expect(out[0]).toEqual(expect.objectContaining({ value: '熟悉 Excel。' }));
    expect(out[0]!.tailored).toBeUndefined();
  });
  it('旧清单读成「采用」但改后句还被拦着：不换', () => {
    const legacy = pack({ tailoring: tailoring(), progress: { resume: 'done' }, findings: [finding('tailor:c1')] });
    const out = suggestFill(field('工作内容'), { profile, lang: 'zh', pack: legacy });
    expect(out[0]!.tailored).toBeUndefined();
    const ok = { ...legacy, confirmedFindings: [findingKey(finding('tailor:c1'))] };
    expect(suggestFill(field('工作内容'), { profile, lang: 'zh', pack: ok })[0]!.tailored).toBe(true);
  });
  it('语言和清单不一致的字段不换；没有清单原样返回', () => {
    const cands = [{ label: 'x', value: 'Built weekly reports.', from: 'field' as const, refId: 'en.experience.0.description', blocked: false }];
    expect(withTailoredText(cands, profile, decided())).toEqual(cands);
    expect(withTailoredText(cands, profile, undefined)).toEqual(cands);
  });
});

describe('packStatusText（列表上的进度那句话，两边共用）', () => {
  const base = { stage: 'collected' as const, interviewNotes: [] as CompanyPack['interviewNotes'] };
  const now = '2026-11-22T12:00:00';
  it('待投递按停在哪一步', () => {
    expect(packStatusText({ ...base }, now)).toBe('还没开始');
    expect(packStatusText({ ...base, stage: 'applying', progress: { resume: 'todo' } }, now)).toBe('该改简历了');
    expect(packStatusText({ ...base, stage: 'applying', progress: { resume: 'done' } }, now)).toBe('简历改好了');
    expect(packStatusText({ ...base, stage: 'applying', progress: { resume: 'done', applyOpenedAt: '2026-11-21T10:00:00' } }, now)).toBe('网申填到一半');
  });
  it('已投递写投了几天（按日历天）', () => {
    expect(packStatusText({ ...base, stage: 'applying', progress: { resume: 'done', formDoneAt: '2026-11-22T08:00:00' } }, now)).toBe('今天投的，等消息');
    expect(packStatusText({ ...base, stage: 'applying', progress: { resume: 'done', formDoneAt: '2026-11-20T23:00:00' } }, now)).toBe('投了 2 天，等消息');
    expect(packStatusText({ ...base, group: 'submitted' }, now)).toBe('等消息');
    expect(packStatusText({ ...base, group: 'submitted', groupChangedAt: '2026-11-21T09:00:00' }, now)).toBe('投了 1 天，等消息');
  });
  it('面试中写面经篇数，已结束写原因', () => {
    expect(packStatusText({ ...base, group: 'interviewing' }, now)).toBe('还没收面经');
    expect(packStatusText({ ...base, group: 'interviewing', interviewNotes: [{ id: 'n', kind: 'interview_note', lang: 'zh', text: '面经' }] as CompanyPack['interviewNotes'] }, now)).toBe('已收 1 篇面经');
    expect(packStatusText({ ...base, group: 'ended', endReason: 'offer' }, now)).toBe('拿到 offer');
    expect(packStatusText({ ...base, group: 'ended' }, now)).toBe('已结束');
  });
});
