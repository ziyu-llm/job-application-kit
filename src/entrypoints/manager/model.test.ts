import { describe, expect, it } from 'vitest';
import { eng } from '../../../tests/fixtures/personas/eng';
import { pivot } from '../../../tests/fixtures/personas/pivot';
import { addEntry, composedText, composeResume, entriesIn, entryToRemove, inOrder, monthNumber, ownEntries, profileToSources, putBackFields, resumeText, saveEntry, type Lang, type Profile, type ProfileField, type ResumeDoc } from '../../contracts';
import { deleteResume, sameResumeText } from './model';
import { compareResume, mergeResume } from './resume-merge';
import { addSkills, removeSkill, skillGroups } from './skills';

const of = (p: Profile, lang: Lang) => p.fields.filter(f => f.lang === lang || f.lang === 'shared');
const value = (p: Profile, id: string) => p.fields.find(f => f.id === id)?.value;

describe('第一次导入', () => {
  it('空的全填上，格式不对、原文里找不到的不要；另一种语言的不动', () => {
    const blank: Profile = { ...eng, resumes: { en: eng.resumes.en }, fields: eng.fields.filter(f => f.lang === 'en') };
    const next = mergeResume(blank, eng.resumes.zh!, [...of(eng, 'zh').map(f => ({ ...f, userEdited: true })), { ...eng.fields[0]!, id: 'bad', value: '简历里没有的值' }]);
    expect(of(next, 'zh').map(f => f.value).sort()).toEqual(of(eng, 'zh').map(f => f.value).sort());
    expect(next.fields.some(f => f.userEdited || f.id === 'bad')).toBe(false);
    expect(next.fields.filter(f => f.lang === 'en')).toEqual(blank.fields); expect(next.thoughts).toEqual(eng.thoughts); expect(next.deepNotes).toEqual(eng.deepNotes);
    expect(profileToSources(next).some(s => s.id === `field:${eng.fields[0]!.id}`)).toBe(true);
  });
  it('手动填过的不覆盖：不一样的列出来问，默认留手动的；技能合在一起', () => {
    let p: Profile = { ...pivot, resumes: {}, formInfo: {}, fields: [{ ...pivot.fields.find(f => f.id === 'zh.basic.0.name')!, value: '许澜', quote: '', userEdited: true }] };
    p = addEntry(p, 'experience', 'zh', { company: '沐川咨询', start: '2024.07', title: '助理研究员' }); p = addEntry(p, 'experience', 'zh', { company: '雾岭数据', start: '2025.12' }); p = addEntry(p, 'skill', 'zh', { skills: 'python、剪辑' });
    const found = of(pivot, 'zh'); const asked = compareResume(p, pivot.resumes.zh!, found);
    expect(asked.map(d => [d.kind, d.title || d.section, d.key, d.now, d.use])).toEqual([['changed', 'basic', 'name', '许澜', false], ['changed', '沐川咨询', 'title', '助理研究员', false]]);
    const next = mergeResume(p, pivot.resumes.zh!, found);
    expect(value(next, 'zh.basic.0.name')).toBe('许澜');
    const jobs = ownEntries(next.fields, 'experience', 'zh').map(e => Object.fromEntries(e.fields.map(f => [f.key, f.value])));
    expect(jobs.map(j => j.company)).toEqual(['Thornbury Insights（上海办公室）', '雾岭数据', '沐川咨询']);
    expect(jobs[2]).toMatchObject({ title: '助理研究员', end: '2024.09', description: expect.stringContaining('Stata') });
    const skills = entriesIn(next.fields, 'skill').flatMap(e => e.fields); expect(skills).toHaveLength(1);
    expect(skills[0]!.value.endsWith('\n剪辑')).toBe(true); expect(skills[0]!.value).not.toContain('python、剪辑');
    // 问完再选用简历里的；中途删掉的不会加回来
    const gone = { ...next, fields: next.fields.filter(f => f.section !== 'award') };
    const picked = mergeResume(gone, gone.resumes.zh!, found, { [asked[0]!.id]: true, [asked[1]!.id]: false }, true);
    expect(value(picked, 'zh.basic.0.name')).toBe('许若澜'); expect(picked.fields.some(f => f.value === '助理研究员')).toBe(true); expect(picked.fields.some(f => f.section === 'award')).toBe(false);
  });
  it('再导入英文简历：共用的电话写法不同就问，默认不改；中文的一项不动', () => {
    const zhOnly: Profile = { ...pivot, resumes: { zh: pivot.resumes.zh }, fields: pivot.fields.filter(f => f.lang !== 'en') };
    const phone = { ...pivot.fields.find(f => f.key === 'phone')!, value: '+86 136-0000-8192', quote: '+86 136-0000-8192' };
    const found = [...pivot.fields.filter(f => f.lang === 'en'), phone];
    expect(compareResume(zhOnly, pivot.resumes.en!, found).map(d => [d.key, d.use])).toEqual([['phone', false]]);
    const next = mergeResume(zhOnly, pivot.resumes.en!, found);
    expect(resumeText(next, 'zh')).toBe(resumeText(pivot, 'zh')); expect(resumeText(next, 'en')).toBe(resumeText(pivot, 'en'));
  });
});

describe('更换简历', () => {
  const resume = { ...pivot.resumes.zh!, text: `${pivot.resumes.zh!.text}\n澜汀数据 数据分析实习生 2026.10 – 至今\n2026.12`, importedAt: '2026-12-16T00:00:00Z' };
  const f = (key: string, v: string): ProfileField => ({ id: `zh.experience.2.${key}`, section: 'experience', index: 2, key, value: v, lang: 'zh', quote: v });
  const found = [...of(pivot, 'zh').filter(x => !(x.section === 'project' && x.index === 1)).map(x => x.id === 'zh.project.0.end' ? { ...x, value: '2026.12', quote: '2026.12' } : x), f('company', '澜汀数据'), f('title', '数据分析实习生'), f('start', '2026.10'), f('end', '至今')];
  it('多出的、改了的、没有的各列一条；默认不删', () => {
    expect(compareResume(pivot, resume, found).map(d => [d.kind, d.title, d.key, d.use])).toEqual([['new', '澜汀数据', undefined, true], ['changed', '政务问答机器人回答质量评测', 'end', true], ['missing', '问卷开放题自动归类小工具', undefined, false]]);
  });
  it('照选的做；新加的按时间排在最前；没选删的都在；简历原文换成新的', () => {
    const asked = compareResume(pivot, resume, found); const next = mergeResume(pivot, resume, found, Object.fromEntries(asked.map(d => [d.id, d.use])));
    expect(ownEntries(next.fields, 'experience', 'zh').map(e => e.fields.find(x => x.key === 'company')!.value)[0]).toBe('澜汀数据');
    expect(value(next, 'zh.project.0.end')).toBe('2026.12'); expect(ownEntries(next.fields, 'project', 'zh')).toHaveLength(2);
    expect(next.resumes.zh!.text).toBe(resume.text); expect(resumeText(next, 'en')).toBe(resumeText(pivot, 'en'));
    const all = mergeResume(pivot, resume, found, Object.fromEntries(asked.map(d => [d.id, true]))); expect(ownEntries(all.fields, 'project', 'zh')).toHaveLength(1);
    const none = mergeResume(pivot, resume, found, Object.fromEntries(asked.map(d => [d.id, false]))); expect(composedText(composeResume(none, 'zh'))).toBe(composedText(composeResume(pivot, 'zh')));
  });
  it('手动改过的：新简历还是改之前的写法就不问；写法也变了才问，默认留手动的', () => {
    const edited = saveEntry(pivot, ownEntries(pivot.fields, 'project', 'zh')[0]!, 'zh', { end: '2027.01' });
    expect(compareResume(edited, pivot.resumes.zh!, of(pivot, 'zh'))).toEqual([]);
    expect(compareResume(edited, resume, found).find(d => d.key === 'end')).toMatchObject({ now: '2027.01', next: '2026.12', use: false });
  });
  it('同一份重新识别：没有不同就一项不变；忽略过的行不再冒出来', () => {
    const p: Profile = { ...pivot, resumes: { ...pivot.resumes, zh: { ...pivot.resumes.zh!, unrecognized: [] } } };
    expect(compareResume(p, p.resumes.zh!, of(p, 'zh'))).toEqual([]);
    const next = mergeResume(p, p.resumes.zh!, of(p, 'zh')); expect(resumeText(next, 'zh')).toBe(resumeText(p, 'zh')); expect(next.resumes.zh!.unrecognized).toEqual([]);
  });
});

describe('一条一条改', () => {
  const at = (p: Profile, i: number) => ownEntries(p.fields, 'experience', 'zh')[i]!;
  it('只改改过的几格，清空就去掉；别处同时改的别的格留着', () => {
    const before = at(pivot, 1); const elsewhere = saveEntry(pivot, before, 'zh', { title: '研究员' });
    const next = saveEntry(elsewhere, before, 'zh', { end: '', company: '沐川' }); const now = Object.fromEntries(at(next, 1).fields.map(f => [f.key, f.value]));
    expect(now).toMatchObject({ company: '沐川', title: '研究员', start: '2024.07' }); expect(now.end).toBeUndefined();
  });
  it('别处已经删掉的，保存时当新加的，填的不丢', () => {
    const entry = at(pivot, 1); const ids = new Set(entry.fields.map(f => f.id));
    const next = saveEntry({ ...pivot, fields: pivot.fields.filter(f => !ids.has(f.id)) }, entry, 'zh', { title: '研究员' });
    expect(Object.fromEntries(at(next, 1).fields.map(f => [f.key, f.value]))).toMatchObject({ company: '沐川咨询', title: '研究员' });
  });
  it('删掉再撤销，和原来一样；中英共用的项目链接，另一种语言在用就留着', () => {
    const shared: Profile = { ...pivot, fields: [...pivot.fields, { id: 'shared.project.0.link', section: 'project', index: 0, key: 'link', value: 'https://p.example.com', lang: 'shared', quote: '' }] };
    const entry = ownEntries(shared.fields, 'project', 'zh')[0]!; const gone = entryToRemove(shared, entry, 'zh'); expect(gone.some(f => f.key === 'link')).toBe(false);
    const after = { ...shared, fields: shared.fields.filter(f => !gone.includes(f)) };
    // 简历照原文排（ADR 0012），这里看「我的资料」的条目
    const names = (q: Profile, lang: 'zh' | 'en') => ownEntries(q.fields, 'project', lang).map(e => e.fields.find(f => f.key === 'name')?.value);
    expect(after.fields.some(f => f.id === 'shared.project.0.link')).toBe(true); expect(names(after, 'zh').join()).not.toContain('政务问答');
    expect(names(putBackFields(after, gone), 'zh')).toEqual(names(shared, 'zh'));
  });
  it('加的经历按时间插进去，简历里原来的先后不动；没写时间的在最后', () => {
    let p = addEntry(pivot, 'experience', 'zh', { company: '甲', start: '2025.12' }); p = addEntry(p, 'experience', 'zh', { company: '乙' });
    expect(inOrder(entriesIn(p.fields, 'experience', 'zh')).map(e => e.fields[0]!.value)).toEqual(['Thornbury Insights（上海办公室）', '甲', '沐川咨询', '乙']);
    expect(['2025.09', '2025 年 9 月', 'Sep 2025', '2025-09-01', '2025', '至今'].map(monthNumber)).toEqual([202509, 202509, 202509, 202509, 202500, 0]);
  });
});

describe('技能标签', () => {
  const text = '编程语言：Python、SQL\n框架: PyTorch（入门，自学）, pandas\n能独立完成从数据清洗到上线的全过程，写过两个插件。';
  it('按行分组，括号里的不拆，整句话不拆', () => {
    expect(skillGroups(text).map(g => [g.label, ...g.items.map(i => i.text)])).toEqual([['编程语言：', 'Python', 'SQL'], ['框架:', 'PyTorch（入门，自学）', 'pandas'], ['', '能独立完成从数据清洗到上线的全过程，写过两个插件。']]);
  });
  it('删一个只动那一小段；一行删空就去掉那一行', () => {
    const item = (t: string, from = text) => skillGroups(from).flatMap(g => g.items).find(i => i.text === t)!;
    expect(removeSkill(text, item('Python')).split('\n')[0]).toBe('编程语言：SQL'); expect(removeSkill(text, item('SQL')).split('\n')[0]).toBe('编程语言：Python');
    const one = removeSkill(text, item('Python')); expect(removeSkill(one, item('SQL', one)).split('\n')[0]).toBe('框架: PyTorch（入门，自学）, pandas');
    expect(removeSkill('Go', item('Go', 'Go'))).toBe('');
  });
  it('加：接在最后，已有的不重复；最后是整句话就另起一行', () => {
    expect(addSkills('Python、SQL', 'sql，Go Go；Rust', 'zh')).toBe('Python、SQL、Go Go、Rust'); expect(addSkills('', 'Go, Rust', 'en')).toBe('Go, Rust'); expect(addSkills(text, 'Go', 'zh')).toBe(`${text}\nGo`);
  });
});

it.each(['zh', 'en'] as const)('删除 %s 简历：只删文件时内容都在；连内容一起删时，手动加的、共用的、另一种语言的都在', lang => {
  const p = addEntry(eng, 'experience', lang, { company: '雾岭数据' });
  const file = deleteResume(p, lang, false); expect(file.resumes[lang]).toBeUndefined(); expect(file.fields).toEqual(p.fields);
  const all = deleteResume(p, lang, true); expect(all.resumes[lang]).toBeUndefined();
  expect(all.fields).toEqual(p.fields.filter(f => f.lang !== lang || f.entry)); expect(all.thoughts).toEqual(eng.thoughts); expect(all.deepNotes).toEqual(eng.deepNotes);
});

describe('手动写的不丢、不重复（任务单 16 审查）', () => {
  const none: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };
  const doc = (text: string): ResumeDoc => ({ lang: 'zh', text, origin: 'paste', warnings: [], importedAt: text });
  const f = (section: ProfileField['section'], index: number, values: Record<string, string>, lang: ProfileField['lang'] = 'zh'): ProfileField[] =>
    Object.entries(values).map(([key, value]) => ({ id: `${lang}.${section}.${index}.${key}`, section, index, key, value, quote: value, lang }));
  const text = (fields: ProfileField[]) => doc(fields.map(x => x.value).join('\n'));
  const load = (fields: ProfileField[], saved = none) => mergeResume(saved, text(fields), fields);
  const defaults = (p: Profile, fields: ProfileField[]) => mergeResume(p, text(fields), fields, Object.fromEntries(compareResume(p, text(fields), fields).map(d => [d.id, d.use])));
  const all = (p: Profile, section: ProfileField['section'], key: string) => ownEntries(p.fields, section, 'zh').map(e => e.fields.find(x => x.key === key)?.value);
  const job = { company: '云帆智能', title: '算法实习生', start: '2025.07', end: '2025.10' };

  it('手打的技能：导入、更换都在；选用新的也不丢手打的', () => {
    const p = load(f('skill', 0, { skills: 'Python、SQL' }), addEntry(none, 'skill', 'zh', { skills: '剪辑、摄影' }));
    const next = f('skill', 0, { skills: 'Python、SQL、Go' });
    expect(all(defaults(p, next), 'skill', 'skills')[0]).toContain('摄影');
    const [asked] = compareResume(p, text(next), next); const used = mergeResume(p, text(next), next, { [asked!.id]: true });
    expect(all(used, 'skill', 'skills')[0]).toBe('Python、SQL、Go\n剪辑、摄影');
  });
  it('连内容一起删：手动加过、改过的条目整条留着', () => {
    let p = addEntry(none, 'experience', 'zh', { company: '云帆智能', description: '自己写的一句' });
    p = load([...f('experience', 0, job), ...f('experience', 1, { company: '雾岭数据', start: '2024.01' })], p);
    const left = deleteResume(p, 'zh', true); expect(all(left, 'experience', 'company')).toEqual(['云帆智能']); expect(all(left, 'experience', 'description')).toEqual(['自己写的一句']); expect(all(left, 'experience', 'title')).toEqual(['算法实习生']);
  });
  it.each([
    ['另一份工作', { ...job, title: '产品经理', start: '2026.07', end: '2026.10' }, 2], ['同一职位第二次去', { ...job, start: '2026.07', end: '2026.10' }, 2],
    ['只改了开始时间', { ...job, start: '2025.06' }, 1], ['只改了职位', { ...job, title: '算法工程实习生' }, 1],
  ])('更换，同一家公司：%s', (_name, changed, count) => {
    const next = defaults(load(f('experience', 0, job)), f('experience', 0, changed)); expect(all(next, 'experience', 'company')).toHaveLength(count);
    expect(all(next, 'experience', 'start')).toContain(changed.start); if (count === 2) expect(all(next, 'experience', 'start')).toContain('2025.07');
  });
  it('2025.7 和 2025.07 是同一个月：不重复，也不问', () => {
    const p = addEntry(none, 'experience', 'zh', { ...job, start: '2025.7' }); const found = f('experience', 0, job);
    expect(compareResume(p, text(found), found)).toEqual([]); expect(all(load(found, p), 'experience', 'company')).toHaveLength(1);
  });
  it('只删文件后再传改过时间的一份：问，不多出一条', () => {
    const p = deleteResume(load(f('experience', 0, job)), 'zh', false); const found = f('experience', 0, { ...job, start: '2025.06' });
    expect(compareResume(p, text(found), found).map(d => [d.key, d.use])).toEqual([['start', false]]); expect(all(load(found, p), 'experience', 'company')).toHaveLength(1);
  });
  it('改过描述，新简历把原来那句写短了：列出来', () => {
    const p = load(f('experience', 0, { ...job, description: '搭建评测流程，并写了周报' })); const edited = saveEntry(p, ownEntries(p.fields, 'experience', 'zh')[0]!, 'zh', { description: '我改的' });
    const found = f('experience', 0, { ...job, description: '搭建评测流程' });
    expect(compareResume(edited, text(found), found)).toMatchObject([{ key: 'description', now: '我改的', next: '搭建评测流程', use: false }]);
  });
  it('新简历里没有了城市、链接、项目链接：列出来，默认留着', () => {
    const name = [...f('basic', 0, { name: '许若澜' }), ...f('project', 0, { name: '抽样工具' })];
    const p = load([...name, ...f('basic', 0, { city: '苏州' }), ...f('link', 0, { url: 'github.com/x' }, 'shared'), ...f('project', 0, { link: 'p.example.com' }, 'shared')]);
    expect(compareResume(p, text(name), name).map(d => [d.kind, d.now, d.use])).toEqual([['missing', '苏州', false], ['missing', 'p.example.com', false], ['missing', 'github.com/x', false]]);
  });
  it('文字一样：换行不同算一样；先后换了不算（甲乙两段互换了技能，复审发现）', () => {
    expect(sameResumeText('甲公司 2024.10\n负责评测', '甲公司\n2024.10\n负责评测')).toBe(true);
    expect(sameResumeText('甲公司 2024.10\n负责评测', '负责评测\n甲公司\n2024.10')).toBe(false);
    expect(sameResumeText('甲公司\n用 Java 写接口\n乙公司\n用 Python 做报表', '甲公司\n用 Python 写接口\n乙公司\n用 Java 做报表')).toBe(false);
    expect(sameResumeText('GPA 3.86 2024.10', 'GPA 3.68 2024.01')).toBe(false); expect(sameResumeText('负责甲，参与乙', '参与甲，负责乙')).toBe(false);
  });
  it('文字一样：只差空格和换行算一样；差一个符号（C++ 和 C#）不算', () => {
    expect(sameResumeText('技能： C++\r\n  Python', '技能：\nC++ Python')).toBe(true);
    expect(sameResumeText('Skills: C++', 'Skills: C#')).toBe(false); expect(sameResumeText('准确率 +3%', '准确率 -3%')).toBe(false);
  });
  it('加技能时写了分类，分类留着', () => expect(addSkills('Python', '工具：Git、python', 'zh')).toBe('Python\n工具：Git'));
});
