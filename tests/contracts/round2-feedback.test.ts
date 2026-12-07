// 第 2 轮验收反馈（2026-11-21）：英文网申表（照着 Apple 招聘页的框）大部分认不出来。
// 定下来的改法：字段不用确认；补经历 / 项目 / 时间的关键词；没有同语言资料就拿另一种语言顶上并标出来；
// First / Last name 从「网申常用资料」取，没填就按英文姓名拆；获奖多一条合在一起的；Month / Year 分开的框拆年月。
// 简历内容全部虚构。
import { describe, expect, it } from 'vitest';
import {
  dateFieldPart,
  datePartText,
  fillMissingMessage,
  matchCandidateOption,
  matchFillTargets,
  parseYearMonth,
  profileToSources,
  suggestFill,
  validateProfileField,
  type FocusedField,
  type Profile,
  type ProfileField,
} from '../../src/contracts';

const field = (label: string, extra: Partial<FocusedField> = {}): FocusedField => ({
  url: 'https://jobs.example.com/apply', fieldToken: 't', label, placeholder: '', name: '', tag: 'input',
  inputType: 'text', maxLength: null, options: null, ...extra,
});

let n = 0;
const f = (lang: ProfileField['lang'], section: ProfileField['section'], index: number, key: string, value: string): ProfileField =>
  ({ id: `${lang}.${section}.${index}.${key}#${n++}`, section, index, key, value, lang, quote: value });

/** 虚构应届生：中文简历拆得全，英文简历只拆了基本信息和教育 */
const profile: Profile = {
  resumes: {}, thoughts: [], deepNotes: [], formInfo: {},
  fields: [
    f('zh', 'basic', 0, 'name', '陈可'),
    f('en', 'basic', 0, 'name', 'Ke Chen'),
    f('shared', 'basic', 0, 'email', 'ke.chen@example.com'),
    f('shared', 'basic', 0, 'phone', '+86 138 0000 0000'),
    f('zh', 'education', 0, 'school', '东川大学'),
    f('en', 'education', 0, 'school', 'Dongchuan University'),
    f('en', 'education', 0, 'major', 'Computer Science'),
    f('zh', 'education', 0, 'degree', '硕士'),
    f('en', 'education', 0, 'start', 'Sep 2024'),
    f('en', 'education', 0, 'end', 'Jun 2026'),
    f('zh', 'experience', 0, 'company', '青禾数据'),
    f('zh', 'experience', 0, 'title', '数据分析实习生'),
    f('zh', 'experience', 0, 'start', '2023.03'),
    f('zh', 'experience', 0, 'end', '2023.11'),
    f('zh', 'experience', 0, 'description', '搭建每周交易额报表'),
    f('zh', 'project', 0, 'name', '推荐系统复现'),
    f('zh', 'project', 0, 'description', '复现两篇推荐论文'),
    f('zh', 'award', 0, 'award', '国家奖学金'),
    f('zh', 'award', 1, 'award', '数学建模省一等奖'),
    f('zh', 'award', 2, 'award', '优秀毕业生'),
  ],
};
const en = { profile, lang: 'en' as const };
const values = (label: string, extra: Partial<FocusedField> = {}, ctx: { profile: Profile; lang: 'zh' | 'en' } = en) =>
  suggestFill(field(label, extra), ctx).map((c) => c.value);

describe('确认这一步去掉了', () => {
  it('没有 confirmed 的字段也合法，也能被推荐、进出处', () => {
    const plain = profile.fields[0]!;
    expect('confirmed' in plain).toBe(false);
    expect(validateProfileField({ ...plain, id: 'zh.basic.0.name' }).ok).toBe(true);
    expect(values('姓名', {}, { profile, lang: 'zh' })).toEqual(['陈可']);
    expect(profileToSources(profile).map((s) => s.text)).toContain('数据分析实习生');
  });
  it('旧数据 confirmed: false 也照样能用', () => {
    const old: Profile = { ...profile, fields: [{ ...f('zh', 'basic', 0, 'name', '陈可'), confirmed: false }] };
    expect(values('姓名', {}, { profile: old, lang: 'zh' })).toEqual(['陈可']);
  });
});

describe('Apple 这类英文表：每个框都认得出', () => {
  it.each([
    ['First Name', 'form.firstName'],
    ['Last Name', 'form.lastName'],
    ['Email Address', 'basic.email'],
    ['Phone Number', 'basic.phone'],
    ['School', 'education.school'],
    ['Degree', 'education.degree'],
    ['Field of Study', 'education.major'],
    ['Employer', 'experience.company'],
    ['Job Title', 'experience.title'],
    ['Job Description', 'experience.description'],
    ['Project Name', 'project.name'],
  ])('%s → %s', (label, target) => {
    expect(matchFillTargets(field(label))[0]).toBe(target);
  });

  it('长词盖住的短词不算：First Name 不推荐全名，Job Description 不推荐项目描述', () => {
    expect(matchFillTargets(field('First Name'))).toEqual(['form.firstName']);
    expect(matchFillTargets(field('', { name: 'lastName' }))).toEqual(['form.lastName']);
    expect(matchFillTargets(field('Job Description'))).toEqual(['experience.description']);
    expect(matchFillTargets(field('Project Name'))).toEqual(['project.name']);
  });

  it('Start Date 列出各段经历的开始时间', () => {
    expect(matchFillTargets(field('Start Date'))).toEqual(expect.arrayContaining(['experience.start', 'education.start', 'project.start']));
    expect(matchFillTargets(field('Start Date'))).not.toContain('experience.end');
  });

  it('标题是问句就当开放题，不拿简历字段对', () => {
    expect(matchFillTargets(field('Why do you want to join our company?'))).toEqual([]);
    expect(matchFillTargets(field('为什么选择我们公司？'))).toEqual([]);
  });
});

describe('语言：同语言优先，没有就拿另一种顶上并标出来', () => {
  it('英文投递有英文版就只给英文版', () => {
    const out = suggestFill(field('School'), en);
    expect(out.map((c) => c.value)).toEqual(['Dongchuan University']);
    expect(out[0]!.otherLang).toBeUndefined();
  });
  it('英文投递但只有中文版：给中文版，标 otherLang = zh', () => {
    const out = suggestFill(field('Job Title'), en);
    expect(out.map((c) => c.value)).toEqual(['数据分析实习生']);
    expect(out[0]!.otherLang).toBe('zh');
    expect(values('Employer')).toEqual(['青禾数据']);
  });
  it('中英共用的电话邮箱不算顶替', () => {
    expect(suggestFill(field('Email'), en)[0]!.otherLang).toBeUndefined();
  });
});

describe('First / Last name', () => {
  it('网申常用资料填了就用填的', () => {
    const p = { ...profile, formInfo: { firstName: 'Keke', lastName: 'Chen' } };
    expect(values('First Name', {}, { profile: p, lang: 'en' })).toEqual(['Keke']);
  });
  it('没填就按英文姓名空格拆，标 derived', () => {
    const first = suggestFill(field('First Name'), en);
    expect(first).toEqual([expect.objectContaining({ value: 'Ke', from: 'form', refId: 'firstName', derived: true })]);
    expect(values('Last Name')).toEqual(['Chen']);
  });
  it('只有中文名就不拆，告诉用户去补', () => {
    const p = { ...profile, fields: profile.fields.filter((x) => !(x.key === 'name' && x.lang === 'en')) };
    expect(values('First Name', {}, { profile: p, lang: 'en' })).toEqual([]);
    expect(fillMissingMessage(field('First Name'), { profile: p, lang: 'en' })).toContain('网申常用资料');
  });
});

describe('获奖：多一条合在一起的', () => {
  it('最前面是「全部获奖」，每条一行，后面再一条条列', () => {
    const out = suggestFill(field('获奖情况', { tag: 'textarea' }), { profile, lang: 'zh' });
    expect(out[0]).toEqual(expect.objectContaining({ refId: 'award.all', value: '国家奖学金\n数学建模省一等奖\n优秀毕业生' }));
    expect(out.filter((c) => c.from === 'field')).toHaveLength(4);
  });
});

describe('Month / Year 分开的框', () => {
  it('认出框只要年或月', () => {
    expect(dateFieldPart(field('Month'))).toBe('month');
    expect(dateFieldPart(field('Start Year'))).toBe('year');
    expect(dateFieldPart(field('入学年份'))).toBe('year');
    expect(dateFieldPart(field('Start Date'))).toBeNull();
  });
  it.each([
    ['2023.03', { year: 2023, month: 3 }],
    ['2023-3', { year: 2023, month: 3 }],
    ['2023年11月', { year: 2023, month: 11 }],
    ['Sep 2024', { year: 2024, month: 9 }],
    ['March 2023', { year: 2023, month: 3 }],
    ['06/2026', { year: 2026, month: 6 }],
    ['2026', { year: 2026, month: null }],
  ])('认出时间 %s', (text, ym) => expect(parseYearMonth(text)).toEqual(ym));
  it('至今 / Present 认不出', () => {
    expect(parseYearMonth('至今')).toBeNull();
    expect(parseYearMonth('Present')).toBeNull();
  });
  it('拆成要填的部分：英文投递月份写英文，中文写「3月」', () => {
    expect(datePartText('2023.03', 'month', 'en')).toBe('March');
    expect(datePartText('2023.03', 'month', 'zh')).toBe('3月');
    expect(datePartText('2023.03', 'year', 'en')).toBe('2023');
  });
  it('只写 Month 的框：列出所有经历的开始和结束月份', () => {
    const out = suggestFill(field('Month', { tag: 'select', inputType: null, options: [] }), en);
    expect(out.map((c) => c.value)).toEqual(expect.arrayContaining(['March', 'November', 'September', 'June']));
    expect(out.every((c) => c.datePart === 'month' && c.raw)).toBe(true);
  });
  it('原生下拉框按数字对选项', () => {
    const c = { value: 'March', datePart: 'month' as const, raw: '2023.03' };
    expect(matchCandidateOption(['January', 'February', 'March'], c)).toBe('March');
    expect(matchCandidateOption(['01', '02', '03'], c)).toBe('03');
    expect(matchCandidateOption(['Jan', 'Feb', 'Mar'], c)).toBe('Mar');
    expect(matchCandidateOption(['1月', '2月', '3月'], c)).toBe('3月');
    expect(matchCandidateOption(['2022', '2023'], { value: '2023', datePart: 'year', raw: '2023.03' })).toBe('2023');
    expect(matchCandidateOption(['本科', '硕士研究生'], { value: '硕士' })).toBe('硕士研究生');
  });
});

describe('认出了但缺资料：说清缺什么、去哪补', () => {
  const empty: Profile = { resumes: {}, thoughts: [], deepNotes: [], fields: [], formInfo: {} };
  it('简历字段缺 → 去「简历与字段」', () => {
    expect(fillMissingMessage(field('Job Title'), { profile: empty, lang: 'en' }))
      .toBe('这个框要填「实习经历 · 职位」，但你的资料里还没有。可以去管理页「简历与字段」补上。');
  });
  it('有资料或根本没认出来都返回 null', () => {
    expect(fillMissingMessage(field('Job Title'), en)).toBeNull();
    expect(fillMissingMessage(field('How did you hear about us'), en)).toBeNull();
  });
});
