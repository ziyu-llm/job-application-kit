import { describe, expect, it } from 'vitest';
import {
  addEntry, applyLang, finalOf, makeBackup, parseBackup, planAutofill, profileForFill, rebuildDraft, removePaperLine, resumeFileFor, setPaperText, staleContact, startDraft, decideOnPaper, mergeDraft, legacyView, printable, composedText, paperBasis, stableText, withDraft,
  type FormSection, type Job, type Lang, type PaperDoc, type Profile, type ResumeDraft, type ScannedField,
} from '../../src/contracts';
import { jobFromSelection } from '../../src/entrypoints/sidepanel/model';
import { algo } from '../fixtures/personas/algo';
import { data } from '../fixtures/personas/data';
import { eng } from '../fixtures/personas/eng';
import { pivot } from '../fixtures/personas/pivot';

const none: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };
const SECTIONS = ['education', 'experience', 'project', 'skill', 'award'];
const base: Job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p', '2026-12-16');
const final = (doc: PaperDoc, basis = 'x', more: Partial<Job> = {}): Job => ({ ...base, resumeFile: { id: 'final', name: '定稿.pdf', type: 'application/pdf' }, finalResume: { doc, basis, fileId: 'final', savedAt: '' }, ...more });
/** 一格一格列出来，空白和行首的圆点不算 */
const values = (profile: Profile, lang: Lang) => profile.fields.filter((f) => SECTIONS.includes(f.section) && (f.lang === lang || f.lang === 'shared') && f.value.trim())
  .map((f) => `${f.section}.${f.index}.${f.key}=${f.value.split('\n').map((l) => l.replace(/^\s*[-•·*●]\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')}`).sort();
const of = (profile: Profile, section: string, index = 0) => Object.fromEntries(profile.fields.filter((f) => f.section === section && f.index === index && f.id.startsWith('final.')).map((f) => [f.key, f.value]));
const idOf = (doc: PaperDoc, part: string) => doc.sections.flatMap((s) => s.items).find((x) => (x.kind === 'entry' ? `${x.org} ${x.role}` : x.text).includes(part))!.id;

describe.each([['algo', algo], ['data', data], ['eng', eng], ['pivot', pivot]] as const)('%s', (_name, profile) => {
  it.each(['zh', 'en'] as const)('%s：定稿没改过时，拆回来的每一格和「我的资料」一样', (lang) => {
    const doc = startDraft(profile, lang).doc;
    expect(values(profileForFill(profile, lang, final(doc)), lang)).toEqual(values(legacyView(profile, lang), lang));
    // 早先存的定稿没记各格是什么
    const old = { ...doc, sections: doc.sections.map((s) => ({ ...s, items: s.items.map(({ parts: _, ...x }) => x) })) } as PaperDoc;
    expect(values(profileForFill(profile, lang, final(old)), lang)).toEqual(values(legacyView(profile, lang), lang));
  });
});

let p = addEntry({ ...none, formInfo: { expectedSalary: '20k' } }, 'basic', 'zh', { name: '许若澜', phone: '136-0000-8192', email: 'ruolan.xu@example.com' });
p = addEntry(p, 'education', 'zh', { school: '澄溪大学', major: '数据科学', degree: '硕士', start: '2025.09', end: '2027.06', gpa: '3.85/4.0', courses: '统计学习' });
p = addEntry(p, 'experience', 'zh', { company: '云帆智能', title: '后端实习生', start: '2025.07', end: '2025.10', description: '参与平台开发\n写周报' });
p = addEntry(p, 'experience', 'zh', { company: '沐川咨询', title: '研究助理', start: '2024.07', end: '2024.09', description: '清洗数据' });
p = addEntry(p, 'skill', 'zh', { skills: 'Go、Python' }); p = addEntry(p, 'award', 'zh', { award: '优秀助教', issuer: '澄溪大学', date: '2026.06' });
const withPhone = (phone: string, from = p): Profile => ({ ...from, fields: from.fields.map((f) => (f.section === 'basic' && f.key === 'phone' ? { ...f, value: phone } : f)) });
const set = (doc: PaperDoc, part: string, field: 'text' | 'org' | 'role' | 'date', to: string) => setPaperText(doc, { id: idOf(doc, part), field }, to);

let n = 0;
const box = (label: string, section: FormSection | null, block = 0, extra: Partial<ScannedField> = {}): ScannedField => ({ fieldToken: `t${++n}`, label, placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, value: '', section, block, ...extra });
const form = () => [box('手机号', null), box('期望薪资', null), ...[1, 2].flatMap((b) => [box('公司名称', 'internship', b), box('职位名称', 'internship', b), box('工作描述', 'internship', b, { tag: 'textarea' })]), box('简历', null, 0, { tag: 'file', inputType: 'file' })];
const fill = (profile: Profile, job?: Job, lang: Lang = 'zh') => { const plan = planAutofill({ fields: form(), adders: [] }, { profile, lang, job }); return { got: plan.fills.map((f) => f.value), file: plan.uploads[0]?.file.id }; };

describe('有定稿的岗位', () => {
  const doc = startDraft(p, 'zh').doc;
  it('经历、每一句、附件照定稿；电话、期望薪资取最新的；删掉的整段不填', () => {
    let d = set(doc, '参与平台开发', 'text', '用 Go 开发平台接口'); d = set(d, '云帆智能', 'role', '后端开发实习生');
    expect(fill(withPhone('139-0000-0001'), final(d))).toEqual({ got: ['139-0000-0001', '20k', '云帆智能', '后端开发实习生', '用 Go 开发平台接口\n写周报', '沐川咨询', '研究助理', '清洗数据'].map((x) => (x === '20k' ? expect.any(String) : x)), file: 'final' });
    d = removePaperLine(d, idOf(d, '沐川咨询')); expect(fill(p, final(d)).got).not.toContain('沐川咨询');
  });
  it('没有定稿（只有草稿、采用过建议）、换回默认文件、没收过的岗位，都照「我的资料」', () => {
    const tailoring = { lang: 'zh' as const, resumeImportedAt: '', createdAt: '', perChange: true as const, changes: [{ id: 'a', before: '写周报', after: { id: 'tailor:a', text: '每周写周报', kind: 'fact' as const, citations: [], placeholder: null }, reason: '', decision: 'accept' as const }] };
    const drafted: Job = { ...base, tailoring, resumeDraft: startDraft(p, 'zh', { tailoring }) };
    for (const job of [undefined, drafted, { ...final(set(doc, '写周报', 'text', '改过的')), resumeFile: undefined }, { ...final(set(doc, '写周报', 'text', '改过的')), resumeFile: { id: 'own', name: 'a.pdf', type: '' } }]) expect(fill(p, job).got).toContain('参与平台开发\n写周报');
  });
  it('定稿以后「我的资料」删了、加了经历：照样是定稿那几段', () => {
    const changed = addEntry({ ...p, fields: p.fields.filter((f) => !(f.section === 'experience' && f.index === 0)) }, 'experience', 'zh', { company: '新公司', title: '实习生' });
    expect(fill(changed, final(doc)).got.filter((x) => /云帆|沐川|新公司/.test(x))).toEqual(['云帆智能', '沐川咨询']);
  });
  it('两个岗位各用各的；另一种语言的表照「我的资料」', () => {
    const a = final(set(doc, '写周报', 'text', '甲的')); const b = final(set(doc, '写周报', 'text', '乙的'));
    expect(fill(p, a).got).toContain('参与平台开发\n甲的'); expect(fill(p, b).got).toContain('参与平台开发\n乙的'); expect(stableText(profileForFill(p, 'en', a))).toBe(stableText(legacyView(p, 'en')));
  });
  it('表格用定稿那种语言；写明中文、英文的上传框，定稿对得上才放', () => {
    const job = { ...final(doc), lang: 'en' as const }; expect(applyLang(job)).toBe('zh');
    const profile = { ...p, resumes: { en: { file: { id: 'en', name: 'en.pdf', type: '' } } } } as unknown as Profile;
    expect(resumeFileFor({ profile, lang: 'zh', job, slot: 'zh' })?.id).toBe('final'); expect(resumeFileFor({ profile, lang: 'zh', job, slot: 'en' })?.id).toBe('en');
    expect(resumeFileFor({ profile, lang: 'zh', job: { resumeFile: { id: 'own', name: '', type: '' } }, slot: 'en' })?.id).toBe('en'); expect(resumeFileFor({ profile, lang: 'zh', job })?.id).toBe('final');
  });
  it('还有【填：…】没补的那一格不填', () => expect(fill(p, final(set(doc, '写周报', 'text', '写周报【填：多少份】'))).got.join()).not.toContain('【填'));
});

describe('在简历上改过的标题行、获奖，拆得准才拆', () => {
  const doc = startDraft(p, 'zh').doc; const edu = (role: string, date = '2025.09 – 2027.06') => of(profileForFill(p, 'zh', final(set(set(doc, '澄溪大学', 'date', date), '澄溪大学', 'role', role))), 'education');
  it('专业、学历', () => {
    expect(edu('应用统计 硕士')).toMatchObject({ school: '澄溪大学', major: '应用统计', degree: '硕士', gpa: '3.85/4.0', courses: '统计学习' });
    expect(edu('数据科学 理学硕士')).toMatchObject({ major: '数据科学', degree: '理学硕士' });
    expect(edu('数据科学')).not.toHaveProperty('degree'); const both = edu('应用统计 理学硕士'); expect(both.major).toBeUndefined(); expect(both.degree).toBeUndefined();
  });
  it('英文的「学历 in 专业」', () => {
    const en = addEntry(none, 'education', 'en', { school: 'Beiling University', degree: 'M.S.', major: 'Statistics' }); const d = startDraft(en, 'en').doc;
    const got = (role: string) => of(profileForFill(en, 'en', final(set(d, 'Beiling', 'role', role))), 'education');
    expect(got('Master of Science in Statistics')).toMatchObject({ degree: 'Master of Science', major: 'Statistics' }); expect(got('M.S. in Data Science')).toMatchObject({ degree: 'M.S.', major: 'Data Science' });
  });
  it.each([['2025.09-2027.06', '2025.09', '2027.06'], ['2025年9月至2027年6月', '2025年9月', '2027年6月'], ['2025年9月至今', '2025年9月', '至今'], ['Sep 2025 to Present', 'Sep 2025', 'Present'], ['2025-09 – 2027-06', '2025-09', '2027-06'], ['2027.06', undefined, '2027.06'], ['2030', undefined, undefined]])('时间 %s', (text, start, end) => {
    const got = edu('数据科学 硕士', text); expect([got.start, got.end]).toEqual([start, end]);
  });
  it('获奖改了名称，时间和颁发单位还在', () => {
    const got = (text: string) => of(profileForFill(p, 'zh', final(set(doc, '优秀助教', 'text', text))), 'award');
    expect(got('院优秀助教，澄溪大学，2026.06')).toEqual({ award: '院优秀助教', issuer: '澄溪大学', date: '2026.06' }); expect(got('院优秀助教')).toEqual({ award: '院优秀助教' });
  });
});

describe('「我的资料」变了', () => {
  const job = final(startDraft(p, 'zh').doc, paperBasis(p, 'zh'), { resumeDraft: startDraft(p, 'zh') });
  it('定稿上的旧电话、旧邮箱', () => {
    const now = withPhone('139-0000-0001'); expect(staleContact(p, job)).toEqual([]); expect(staleContact(now, job)).toEqual(['phone']); expect(staleContact(now, base)).toEqual([]);
    expect(staleContact(withPhone('+86 136 0000 8192'), job)).toEqual([]); expect(staleContact({ ...now, fields: now.fields.map((f) => (f.key === 'email' ? { ...f, value: 'new@example.com' } : f)) }, job)).toEqual(['phone', 'email']);
    const kept = { ...job, resumeDraft: { ...job.resumeDraft!, kept: paperBasis(now, 'zh') } }; expect(staleContact(now, kept)).toEqual([]); expect(staleContact(withPhone('139-0000-0002'), kept)).toEqual(['phone']);
    expect(staleContact(p, final(setPaperText(job.finalResume!.doc, { id: 'c0', field: 'text' }, '电话：137-0000-0003'), job.finalResume!.basis))).toEqual([]);
  });
  const change = (id: string, before: string, after: string | null) => ({ id, before, after: after === null ? null : { id: `tailor:${id}`, text: after, kind: 'fact' as const, citations: [], placeholder: null }, reason: '' });
  const tailoring = { lang: 'zh' as const, resumeImportedAt: '', createdAt: '', perChange: true as const, changes: [change('a', '参与平台开发', '开发平台接口'), change('b', '写周报', null), change('c', '清洗数据', '清洗并合并数据')] };
  const text = (d: ResumeDraft) => composedText(printable(d.doc));
  it('重新生成：采用过的照用，手动改的换掉，没处理的还能处理；撤销后一字不差，后来改的也留着', () => {
    const owner: Job = { ...base, tailoring }; let old = decideOnPaper(decideOnPaper(startDraft(p, 'zh', owner), 'a', true), 'b', true);
    old = { ...old, doc: set(old.doc, '沐川咨询', 'role', '手动改的职位') };
    const now = addEntry({ ...withPhone('139-0000-0001'), fields: withPhone('139-0000-0001').fields.map((f) => (f.value === '沐川咨询' ? { ...f, value: '沐川数据' } : f)) }, 'project', 'zh', { name: '抽样工具', description: '写脚本' });
    const next = rebuildDraft(now, owner, old); expect(next.basis).toBe(paperBasis(now, 'zh'));
    for (const part of ['139-0000-0001', '开发平台接口', '沐川数据 研究助理', '抽样工具']) expect(text(next)).toContain(part);
    for (const part of ['手动改的职位', '写周报', '136-0000']) expect(text(next)).not.toContain(part);
    expect(Object.keys(next.done)).toEqual(['a', 'b']); expect(text(decideOnPaper(next, 'c', true))).toContain('清洗并合并数据');
    const ids = next.doc.sections.flatMap((s) => s.items.map((x) => x.id)); expect(new Set(ids).size).toBe(ids.length);
    expect(mergeDraft(next, old, next).basis).toBe(old.basis); expect(text(mergeDraft(next, old, next))).toBe(text(old));
    const later = { ...next, doc: set(next.doc, '优秀助教', 'text', '后来改的') }; const back = text(mergeDraft(next, old, later)); expect(back).toContain('后来改的'); expect(back).toContain('手动改的职位'); expect(back).not.toContain('抽样工具');
  });
  it('资料里删掉了整类，重新生成后再撤销，那一类还在', () => {
    const old = startDraft(p, 'zh'); const now = { ...p, fields: p.fields.filter((f) => f.section !== 'award') }; const next = rebuildDraft(now, base, old); expect(text(next)).not.toContain('优秀助教');
    const later = { ...next, doc: set(next.doc, '写周报', 'text', '后来改的') }; const back = text(mergeDraft(next, old, later)); expect(back).toContain('优秀助教'); expect(back).toContain('后来改的');
  });
  it('备份导出再导入，草稿、定稿、「保持不变」都在', () => {
    const kept = withDraft({ ...job, tailoring }, { ...startDraft(p, 'zh', { tailoring }), kept: 'k' });
    const made = parseBackup(JSON.stringify(makeBackup({ profile: p, packs: [kept], settings: { apiKey: null }, files: { final: 'QUJD' } })));
    expect(made).toMatchObject({ ok: true }); const back = made.ok ? made.data.packs[0] : undefined; expect(stableText(back!.resumeDraft)).toBe(stableText(kept.resumeDraft)); expect(back!.resumeDraft!.kept).toBe('k'); expect(stableText(finalOf(back!))).toBe(stableText(kept.finalResume)); expect(made.ok && made.data.files).toEqual({ final: 'QUJD' });
  });
});
