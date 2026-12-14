import { describe, expect, it } from 'vitest';
import { classifyHeading, pickAutoOption, planAutofill, strictTargets, type FormSection, type ScannedField } from '.';
import { pivot } from '../../tests/fixtures/personas/pivot';

let n = 0;
const f = (label: string, extra: Partial<ScannedField> = {}): ScannedField => ({
  fieldToken: `t${++n}`, label, placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, value: '', section: null, block: 0, ...extra,
});
const at = (section: FormSection, block: number, labels: (string | [string, Partial<ScannedField>])[]) =>
  labels.map((l) => (typeof l === 'string' ? f(l, { section, block }) : f(l[0], { section, block, ...l[1] })));
const plan = (fields: ScannedField[], lang: 'zh' | 'en' = 'en', adders: { token: string; section: FormSection }[] = [], profile = pivot) => {
  const p = planAutofill({ fields, adders }, { profile, lang });
  return { ...p, got: p.fills.map((x) => [x.title, x.value]) };
};

describe('标题要整个对得上', () => {
  it.each([
    ['First Name*', 'form.firstName'], ['Legal Name', 'basic.name'], ['Email Address (required)', 'basic.email'], ['LinkedIn Profile URL', 'form.linkedin'],
    ['Phone', 'basic.phone'], ['Location (City)*', 'basic.city'], ['请输入您的手机号', 'basic.phone'], ['真实姓名：', 'basic.name'], ['毕业院校', 'education.school'], ['Website', 'basic.website'],
  ])('%s → %s', (label, target) => expect(strictTargets(label).targets).toEqual([target]));
  it.each(['Other Website', 'Company URL', 'Phone Device Type', 'Location', 'Current company', '公司电话', '父亲姓名', 'Reference name', 'User name', 'Are you open to relocation to our city?', 'Email me about new jobs', '(Optional) Personal Preferences', 'Country'])(
    '%s 不填', (label) => expect(strictTargets(label).targets).toEqual([]));
  it('年、月分开的框', () => {
    expect(strictTargets('Start Date Month')).toMatchObject({ part: 'month' });
    expect(strictTargets('From MM/YYYY').part).toBeNull();
  });
});

describe('基本信息', () => {
  it('有答案的填，没有的、开放题、已有内容的不动', () => {
    const { got } = plan([f('First Name*'), f('Last Name*'), f('Email*', { value: 'old@example.com' }), f('Phone'), f('Country'), f('Why do you want to join us?', { tag: 'textarea' })]);
    expect(got).toEqual([['First Name*', 'Ruolan'], ['Last Name*', 'Xu'], ['Phone', expect.stringContaining('136')]]);
  });
  it('名和姓没填时不拿英文姓名拆出来的顶上', () => {
    const profile = { ...pivot, formInfo: { ...pivot.formInfo, firstName: '', lastName: '' } };
    expect(plan([f('First Name'), f('Last Name')], 'en', [], profile).got).toEqual([]);
  });
  it('英文表不填中文，也不拿中文版顶上', () => {
    const profile = { ...pivot, fields: pivot.fields.filter((x) => x.lang !== 'en') };
    expect(plan([f('Full name'), f('Gender'), f('Expected salary')], 'en', [], profile).got).toEqual([]);
  });
  it('紧急联系人、推荐人的框不填本人的', () => {
    expect(plan([f('姓名', { section: 'person' }), f('手机', { section: 'person' })], 'zh').got).toEqual([]);
  });
  it('经历里的城市不是现居城市', () => expect(plan([f('City', { section: 'experience' })]).got).toEqual([]));
  it('字数放不下就不填', () => expect(plan([f('Email', { maxLength: 5 })]).got).toEqual([]));
});

describe('好几段经历', () => {
  const job = ['Job Title', 'Company', 'From Month', 'From Year', 'To Month', 'To Year'];
  it('每段对每段，年月拆开填', () => {
    const { got, adds } = plan([...at('experience', 1, job), ...at('experience', 2, job)], 'en', [{ token: 'add', section: 'experience' }]);
    expect(got).toEqual([
      ['Job Title', 'Data Science Intern'], ['Company', 'Thornbury Insights (Shanghai office)'], ['From Month', '06'], ['From Year', '2026'], ['To Month', '09'], ['To Year', '2026'],
      ['Job Title', 'Research Assistant (summer)'], ['Company', 'Muchuan Consulting'], ['From Month', '07'], ['From Year', '2024'], ['To Month', '09'], ['To Year', '2024'],
    ].map(([a, b]) => [a, a === 'Job Title' || a === 'Company' ? expect.stringContaining(b!.split(' (')[0]!) : b]));
    expect(adds).toEqual([]);
  });
  it('没有小标题隔开时，标题重复就算下一段', () => {
    const { got } = plan(['School', 'Degree', 'School', 'Degree'].map((l) => f(l, { section: 'education', block: 1 })));
    expect(got.filter(([t]) => t === 'School').map(([, v]) => v)).toEqual(['Chengxi University', 'Nanting University of Finance and Economics']);
  });
  it('空格不够就要点添加；都放下了不再加', () => {
    const add = [{ token: 'add', section: 'experience' as const }];
    expect(plan([], 'en', add).adds).toEqual([{ token: 'add', section: 'experience' }]);
    expect(plan(at('experience', 1, job), 'en', add).adds).toHaveLength(1);
    const full = [...at('experience', 1, [['Company', { value: 'Muchuan Consulting' }]]), ...at('experience', 2, ['Company'])];
    const p = plan(full, 'en', add);
    expect(p.adds).toEqual([]);
    expect(p.got).toEqual([['Company', expect.stringContaining('Thornbury')]]);
  });
  it('已有内容认不出是哪一段：不动，也不再加', () => {
    const p = plan([...at('experience', 1, [['Company', { value: 'Some Other Ltd' }], 'Job Title']), ...at('experience', 2, ['Company'])], 'en', [{ token: 'add', section: 'experience' }]);
    expect(p).toMatchObject({ fills: [], adds: [] });
  });
  it('没有小标题、只有一组、资料里有两段：看不出填哪段，留空', () => {
    expect(plan([f('学校'), f('专业')], 'zh').got).toEqual([]);
    const one = { ...pivot, fields: pivot.fields.filter((x) => x.section !== 'education' || x.index === 0) };
    expect(plan([f('学校'), f('专业')], 'zh', [], one).got).toEqual([['学校', '澄溪大学'], ['专业', '数据科学']]);
  });
  it('单独一个「Start date」可能在问最早什么时候能来，不填', () => {
    expect(plan([f('Start Date')]).got).toEqual([]);
    expect(plan(at('education', 1, ['Start Date'])).got).toEqual([]);
  });
  it('同时有工作经历和实习经历时，只填实习', () => {
    const p = plan([...at('experience', 1, ['公司']), ...at('internship', 2, ['公司'])], 'zh');
    expect(p.got).toHaveLength(1);
    expect(p.fills[0]!.fieldToken).toBe(`t${n}`);
  });
  it('「至今」不写进时间框；要具体到哪天、资料没有的不填', () => {
    const date = { placeholder: 'MM/YYYY' };
    expect(plan(at('project', 1, ['Project Name', ['Start Date', date], ['End Date', date]])).got.slice(1)).toEqual([['Start Date', '09/2026']]);
    expect(plan(at('project', 1, ['Project Name', ['Start Date', { inputType: 'date' }]])).got).toHaveLength(1);
    expect(plan(at('project', 1, ['Project Name', ['Start Date', { inputType: 'month' }]])).got[1]).toEqual(['Start Date', '2026-09']);
  });
});

describe('下拉框只选唯一对得上的', () => {
  const pick = (options: string[], value: string, target = 'education.degree') => pickAutoOption(options, { target: target as 'education.degree', value });
  it('学历按层次对', () => {
    expect(pick(['大专', '本科', '硕士研究生', '博士研究生'], '硕士')).toBe('硕士研究生');
    expect(pick(["Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Master of Business Administration (M.B.A.)'], 'M.S.')).toBe("Master's Degree");
    expect(pick(['Master of Science', 'Master of Arts'], 'Master')).toBeNull();
    expect(pick(["Bachelor's Degree", "Master's Degree", 'Doctorate'], 'B.Econ.')).toBe("Bachelor's Degree");
    expect(pick(["Bachelor's or Master's"], 'Master')).toBeNull();
  });
  it('名字互相包含不算对上', () => expect(pick(['上海大学'], '上海大学悉尼工商学院', 'education.school')).toBeNull());
  it('城市带国家的能对上，重名的不选', () => {
    expect(pick(['Suzhou, Jiangsu, China', 'Shanghai, China'], 'Suzhou', 'basic.city')).toBe('Suzhou, Jiangsu, China');
    expect(pick(['Suzhou, Jiangsu, China', 'Suzhou, Anhui, China'], 'Suzhou', 'basic.city')).toBeNull();
    expect(pick(['Suzhou, Jiangsu, China', 'Suzhou, Fujian, China'], 'Suzhou, Jiangsu', 'basic.city')).toBe('Suzhou, Jiangsu, China');
    expect(pick(['Shanghai, China', 'Shanghaiba, Sichuan, China', 'Shanghai, North Carolina, United States'], 'Shanghai', 'basic.city')).toBe('Shanghai, China');
    expect(pick(['Shanghai, North Carolina, United States'], 'Shanghai', 'basic.city')).toBeNull();
    const cambridge = ['Cambridge, England, United Kingdom', 'Cambridge, Massachusetts, United States', 'Cambridge, Maryland, United States'];
    expect(pick(cambridge, 'Cambridge', 'basic.city')).toBeNull();
    expect(pick(cambridge, 'Cambridge, MA', 'basic.city')).toBe('Cambridge, Massachusetts, United States');
    expect(pick(cambridge, 'Cambridge, UK', 'basic.city')).toBe('Cambridge, England, United Kingdom');
    expect(pick(['New York, New York, United States', 'West New York, New Jersey, United States'], 'New York, NY, USA', 'basic.city')).toBe('New York, New York, United States');
  });
});

it('小标题认得出是哪一块', () => {
  expect(['Work Experience', 'Education 2', '实习经历', '项目经历', '紧急联系人', 'Referral', 'Personal information', '工作经验要求说明：请如实填写下面的所有内容，不得隐瞒任何一段工作经历，否则取消资格并且不再录用'].map(classifyHeading))
    .toEqual(['experience', 'education', 'internship', 'project', 'person', 'person', null, null]);
});

describe('区号单独一格时，号码框不带区号', () => {
  const phone = (value: string, code = 'Country Phone Code*') => {
    const profile = { ...pivot, fields: pivot.fields.map((x) => (x.section === 'basic' && x.key === 'phone' ? { ...x, value } : x)) };
    return planAutofill({ fields: [f(code), f('Phone Number*')], adders: [] }, { profile, lang: 'en' }).fills.find((x) => x.target === 'basic.phone')?.value;
  };
  it.each([['+86 136-0000-8192', '13600008192'], ['+8613600008192', '13600008192'], ['(+86) 136 0000 8192', '13600008192'], ['0086-13600008192', '13600008192'], ['136-0000-8192', '13600008192'], ['+1 (212) 555-0100', '2125550100']])('%s → %s', (value, want) => expect(phone(value)).toBe(want));
  it('认不出区号到哪里为止就留空', () => expect(phone('+999 13600008192')).toBeUndefined());
  it('没有单独的区号格时，原样填', () => expect(phone('+86 136-0000-8192', 'Email')).toBe('+86 136-0000-8192'));
});
