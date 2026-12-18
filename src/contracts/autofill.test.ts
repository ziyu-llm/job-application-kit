import { describe, expect, it } from 'vitest';
import { blankRequired, classifyHeading, CURRENT_BOX, isOpenQuestion, pickAutoOption, planAutofill, skillNames, strictTargets, type FormSection, type ScannedField } from '.';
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
    ['Country*', 'form.country'], ['Country Phone Code*', 'basic.phoneCode'], ['Phone Device Type*', 'basic.phoneType'], ['Province or City', 'form.province'],
  ])('%s → %s', (label, target) => expect(strictTargets(label).targets).toEqual([target]));
  it.each(['Other Website', 'Company URL', 'Location', 'Current company', '公司电话', '父亲姓名', 'Reference name', 'User name', 'Are you authorized to work in the US without sponsorship?', 'Are you open to new ideas?', 'Email me about new jobs', '(Optional) Personal Preferences', 'Have you ever worked for a government agency?'])(
    '%s 不填', (label) => expect(strictTargets(label).targets).toEqual([]));
  it('年、月分开的框', () => {
    expect(strictTargets('Start Date Month')).toMatchObject({ part: 'month' });
    expect(strictTargets('From MM/YYYY').part).toBeNull();
  });
});

describe('基本信息', () => {
  it('有答案的填，没有的、开放题、已有内容的不动', () => {
    const { got } = plan([f('First Name*'), f('Last Name*'), f('Email*', { value: 'old@example.com' }), f('Phone'), f('Country'), f('Why do you want to join us?', { tag: 'textarea' })]);
    expect(got).toEqual([['First Name*', 'Ruolan'], ['Last Name*', 'Xu'], ['Phone', expect.stringContaining('136')], ['Country', 'China']]);
  });
  it('名和姓没填时，用英文简历的姓名拆', () => {
    const profile = { ...pivot, formInfo: { ...pivot.formInfo, firstName: '', lastName: '' } };
    expect(plan([f('First Name'), f('Last Name')], 'en', [], profile).got).toEqual([['First Name', 'Ruolan'], ['Last Name', 'Xu']]);
  });
  it('英文表不填中文，也不拿中文版顶上', () => {
    const profile = { ...pivot, fields: pivot.fields.filter((x) => x.lang !== 'en') };
    expect(plan([f('Full name'), f('Gender'), f('Expected salary'), f('First name')], 'en', [], { ...profile, formInfo: { ...profile.formInfo, firstName: '' } }).got).toEqual([]);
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
    expect(plan([], 'en', add).adds).toEqual([{ token: 'add', section: 'experience', left: 2 }]);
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
    const near = (options: string[], value: string, raw: string) => pickAutoOption(options, { target: 'basic.city', value, raw });
    expect(near(['Suzhou, Jiangsu, China', 'Suzhou, Anhui, China', 'Suzhou, Jiangsu, China'], 'Suzhou', 'Jiangsu|中国大陆')).toBe('Suzhou, Jiangsu, China');
    expect(near(['Shanghai, China', 'Shanghai, North Carolina, United States'], 'Shanghai', '|中国大陆')).toBe('Shanghai, China');
    expect(near(['Portland, Oregon, United States', 'Portland, Maine, United States'], 'Portland', 'Oregon|美国')).toBe('Portland, Oregon, United States');
    expect(near(['Portland, Oregon, United States', 'Portland, Maine, United States'], 'Portland', '|美国')).toBeNull();
    expect(pick(['Suzhou, Jiangsu, China', 'Suzhou, Fujian, China'], 'Suzhou, Jiangsu', 'basic.city')).toBe('Suzhou, Jiangsu, China');
    expect(pick(['Shanghai, China', 'Shanghaiba, Sichuan, China', 'Shanghai, North Carolina, United States'], 'Shanghai', 'basic.city')).toBe('Shanghai, China');
    expect(pick(['Shanghai, North Carolina, United States'], 'Shanghai', 'basic.city')).toBeNull();
    // 只有州、国家一样，城市不一样：不是同一个地方
    expect(pick(['Boston, MA, USA', 'Toronto, ON, Canada'], 'Portland, OR, USA', 'basic.city')).toBeNull();
    expect(pick(['Salem, OR', 'Portland, ME'], 'Portland, OR', 'basic.city')).toBeNull();
    expect(pick(['Boston, MA, USA', 'Portland, OR, USA'], 'Portland, OR, USA', 'basic.city')).toBe('Portland, OR, USA');
    // 最后一截是国家的，不拿国家比（复审发现）
    expect(pick(['上海，中国', '北京，中国'], '广州，中国', 'basic.city')).toBeNull();
    expect(pick(['上海，中国', '北京，中国'], '广州，中国', 'form.expectedCity')).toBeNull();
    expect(pick(['上海·中国', '广州·中国'], '广州', 'form.expectedCity')).toBe('广州·中国');
    expect(pick(['上海，中国', '广州，中国'], '广州，中国', 'basic.city')).toBe('广州，中国');
    expect(pick(['广东·深圳市', '广东·广州市'], '深圳', 'basic.city')).toBe('广东·深圳市');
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

describe('Workday 第 1 页', () => {
  const box = (label: string, value: string, extra: Partial<ScannedField> = {}) => f(label, { tag: 'combobox', value, preset: true, ...extra });
  const person = (city: string, info: object = {}) => ({ ...pivot, formInfo: { ...pivot.formInfo, country: '', province: '', ...info }, fields: pivot.fields.map((x) => (x.section === 'basic' && x.key === 'city' && x.lang === 'en' ? { ...x, value: city } : x)) });
  it('网站预先选好的美国和 +1，按资料换成中国；用户碰过的不换', () => {
    const fields = [box('Country*', 'United States of America'), box('Country Phone Code*', 'United States of America (+1)'), f('Phone Number*')];
    expect(plan(fields).fills.map((x) => [x.value, !!x.replace])).toEqual([['China', true], ['+86', true], ['13600008192', false]]);
    expect(plan(fields.map((x) => ({ ...x, preset: undefined }))).got).toEqual([['Phone Number*', '13600008192']]);
    expect(plan([box('Country*', 'China'), box('Country Phone Code*', 'China (+86)')]).got).toEqual([]);
  });
  it('没填国家和省时，从简历里的城市推', () => {
    const fields = [f('Country'), f('City'), f('Province or City')];
    expect(plan(fields, 'en', [], person('Hangzhou, China')).got.map(([, v]) => v)).toEqual(['China', 'Hangzhou', 'Zhejiang']);
    expect(plan(fields, 'en', [], person('New York, NY')).got.map(([, v]) => v)).toEqual(['United States', 'New York', 'New York']);
    expect(plan(fields, 'en', [], person('Suzhou')).got.map(([, v]) => v)).toEqual(['Suzhou']);
  });
  it('两组标题一样的中文姓名框：name 带 Local 的写汉字，另一组写拼音', () => {
    const zh = pivot.fields.find((x) => x.key === 'name' && x.lang === 'zh')!.value;
    expect(plan([f('Chinese Family Name', { name: 'legalName--lastNameLocal' }), f('Chinese Given Name', { name: 'legalName--firstNameLocal' }), f('Chinese Family Name', { name: 'legalName--lastName' }), f('Chinese Given Name', { name: 'legalName--firstName' })]).got.map(([, v]) => v))
      .toEqual([zh[0], zh.slice(1), 'Xu', 'Ruolan']);
  });
  it('每个岗位答案不同的三题：不填、不提醒去补，也不当开放题让 AI 写', () => {
    const asks = ['How Did You Hear About Us?*', 'Please tell us how you heard about this opportunity. ✱', '招聘信息渠道来源', '应聘渠道', 'Have you previously worked for NVIDIA as an employee or contractor?*', '是否曾在本公司', '是否有亲友在本公司就职*', '是否有亲友在本公司任职，如有请说明', '亲属任职回避'];
    const old = { ...pivot, formInfo: { ...pivot.formInfo, jobSource: '公司官网', workedBefore: '没有', relatives: '没有' } };
    for (const ask of asks) {
      for (const field of [f(ask), f(ask, { tag: 'radio', options: ['是', '否', 'Yes', 'No', '公司官网'] })]) expect(plan([field], 'zh', [], old)).toMatchObject({ got: [], missing: [] });
      expect(isOpenQuestion(ask, false), ask).toBe(false);
    }
  });
  it('资料里没有的，记下来提醒补一次', () => {
    expect(plan([f('Address Line 1'), f('Postal Code'), f('Phone')], 'en', [], { ...pivot, formInfo: {} }).missing).toEqual(['address', 'postalCode']);
  });
  it('电话前面紧挨着的 Country 是手写的文本框：要的是国家，不写区号', () => {
    expect(plan([f('Country*'), f('Phone*')]).got).toEqual([['Country*', 'China'], ['Phone*', expect.stringContaining('136')]]);
    expect(plan([f('Country*', { tag: 'select', options: ['China (+86)', 'United States (+1)'] }), f('Phone*')]).got[0]).toEqual(['Country*', 'China (+86)']);
  });
  it('电话前面紧挨着的 Country 是区号', () => {
    expect(plan([f('Country*', { tag: 'combobox' }), f('Phone*')]).got).toEqual([['Country*', '+86'], ['Phone*', expect.stringContaining('136')]]);
  });
  it('区号、省份、电话类型的选项只选唯一对得上的', () => {
    const pick = (options: string[], target: string, value: string, raw?: string) => pickAutoOption(options, { target: target as never, value, raw });
    expect(pick(['Canada (+1)', 'United States of America (+1)', 'China (+86)', 'Andorra (+376)'], 'basic.phoneCode', '+1', '美国')).toBe('United States of America (+1)');
    expect(pick(['Canada (+1)', 'United States of America (+1)'], 'basic.phoneCode', '+1')).toBeNull();
    expect(pick(['Home', 'Home Cellular'], 'basic.phoneType', 'Mobile')).toBe('Home Cellular');
    expect(pick(['Nei Mongol', 'Shaanxi', 'Shanxi'], 'form.province', '内蒙古')).toBe('Nei Mongol');
  });
});

describe('Workday 经历页', () => {
  it('技能一个个填，括号里的程度和前面的分类名去掉', () => {
    expect(skillNames('Languages: Python, SQL (basic); Git\n- PyTorch (beginner), python')).toEqual(['python', 'SQL', 'Git', 'PyTorch']);
    const { fills } = planAutofill({ fields: [f('Type to Add Skills', { tag: 'combobox', many: true }), f('Email')], adders: [] }, { profile: pivot, lang: 'en' });
    expect(fills[0]!.target).toBe('basic.email');
    expect(fills.slice(1).every((x) => x.append && x.target === 'skill.skills')).toBe(true);
    expect(fills.slice(1).map((x) => x.value)).toContain('SQL');
  });
  it('选技能和学位：认同名的，分不清就不选', () => {
    const skill = (options: string[], value: string) => pickAutoOption(options, { target: 'skill.skills', value });
    expect(skill(['Python (Programming Language)', 'Python IDLE'], 'Python')).toBe('Python (Programming Language)');
    expect(skill(['SQL', 'U-SQL', 'Structured Query Language (SQL)'], 'sql')).toBe('SQL');
    expect(skill(['Panda3D', 'Asset Panda'], 'pandas')).toBeNull();
    expect(pickAutoOption(['PhD', 'MBA', 'Masters', 'Doctorate', 'Bachelors'], { target: 'education.degree', value: 'Ph.D.' })).toBe('PhD');
  });
  it('只认「目前在职」的勾选框', () => {
    for (const t of ['I currently work here', 'Current role', '至今']) expect(CURRENT_BOX.test(t)).toBe(true);
    for (const t of ['I agree to the terms', 'I currently require sponsorship', 'I am currently authorized to work here']) expect(CURRENT_BOX.test(t)).toBe(false);
  });
});

describe('中文网申', () => {
  const zh = (fields: ScannedField[], profile = pivot, adders: { token: string; section: FormSection }[] = []) => plan(fields, 'zh', adders, profile);
  const values = (p: { got: unknown[][] }) => p.got.map((g) => g[1]);
  const info = (extra: object) => ({ ...pivot, formInfo: { ...pivot.formInfo, ...extra } });

  it.each([
    ['是否接受调剂工作地', 'form.acceptTransfer'],
    ['职位方向', 'form.expectedRole'], ['语种', 'form.language'], ['出生日期 (年龄)', 'form.birthDate'], ['自我描述', 'thought.self_evaluation'],
  ])('%s → %s', (label, target) => expect(strictTargets(label).targets).toEqual([target]));

  it('国内手机号只写 11 位数字；英文表照原样', () => {
    expect(values(zh([f('手机号码')]))).toEqual(['13600008192']);
    expect(values(plan([f('Phone')]))[0]).toContain('-');
  });
  it('最高学历、毕业时间取最高的那一段', () => {
    const p = zh([f('最高学历'), f('毕业时间', { placeholder: '年' })]);
    expect(p.fills.map((x) => x.target)).toEqual(['education.degree', 'education.end']);
    expect(p.got[0]![1]).toMatch(/硕士/);
  });
  it('生日要写到哪一天，资料里只有年月：不填，提醒补', () => {
    const date = () => f('出生日期', { inputType: 'date' });
    expect(values(zh([date()]))).toEqual(['2002-08-16']);
    expect(zh([date()], info({ birthDate: '2002-08' }))).toMatchObject({ got: [], missing: ['birthDate'] });
  });
  it('起止时间缺月份：要月份的表说清是哪一段，只要年份的照填、不提醒，已经填好的不提醒', () => {
    const profile = { ...pivot, fields: pivot.fields.map((x) => (x.lang === 'en' && x.section === 'experience' && x.index === 0 && x.key === 'end' ? { ...x, value: '2026' } : x)) };
    const company = pivot.fields.find((x) => x.lang === 'en' && x.section === 'experience' && x.index === 0 && x.key === 'company')!.value;
    const job = (...end: (string | [string, Partial<ScannedField>])[]) => plan(at('experience', 1, ['Company', ...end]), 'en', [], profile);
    expect(job('To Month', 'To Year')).toMatchObject({ got: [['Company', company], ['To Year', '2026']], noMonth: [company] });
    expect(job('To Year').noMonth).toEqual([]);
    expect(job(['To Month', { value: '09' }], 'To Year').noMonth).toEqual([]);
    expect(plan(at('experience', 1, ['Company', 'To Month', 'To Year'])).noMonth).toEqual([]);
  });
  it('语言只填第一条，「掌握程度」不在语言那块里不填', () => {
    const lang = (block: number) => at('language', block, ['语种', ['掌握程度', { tag: 'combobox' }]]);
    expect(values(zh([...lang(1), ...lang(2)]))).toEqual(['英语', '熟练']);
    expect(values(zh([f('掌握程度')]))).toEqual([]);
  });
  it('获奖那句话里只有年份：年月两个下拉框都留空，不编月份', () => {
    const p = zh(at('award', 1, [['获奖时间 年份', { tag: 'combobox' }], ['获奖时间 月份', { tag: 'combobox' }], '奖项名称']));
    expect(p.fills.map((x) => x.target)).toEqual(['award.award']);
  });
  it('网站解析简历填错的换成资料里的；用户自己写的不动', () => {
    expect(zh([f('姓名', { value: '解析错的名字', parsed: true })]).fills[0]).toMatchObject({ value: '许若澜', replace: true });
    expect(zh([f('姓名', { value: '我自己写的' })]).fills).toEqual([]);
  });
  it.each<[string[], string, string, string | null]>([
    [['中共党员', '中共预备党员', '共青团员'], 'form.politicalStatus', '中共党员', '中共党员'],
    [['中共党员', '中共预备党员', '共青团员'], 'form.politicalStatus', '中共预备党员', '中共预备党员'],
    [['汉', '回'], 'form.ethnicity', '汉族', '汉'],
    [['深圳市', '上海市'], 'form.expectedCity', '苏州、上海', '上海市'],
    [['深圳市', '广州市'], 'form.expectedCity', '苏州、上海', null],
    [['研发类', '产品类'], 'form.expectedRole', '产品、技术', '产品类'],
    [['B2：能交流', 'C1：能即兴演讲'], 'form.languageLevel', '熟练', 'C1：能即兴演讲'],
    [['接受', '不接受'], 'form.acceptTransfer', '是', '接受'],
    [['接受', '不接受'], 'form.acceptTransfer', '否', '不接受'],
  ])('%j 里选 %s=%s → %s', (options, target, value, want) => expect(pickAutoOption(options, { target, value } as Parameters<typeof pickAutoOption>[1])).toBe(want));
});

describe('点了「添加」才出现框的几块（飞书）', () => {
  const basic = (key: string, value: string) => ({ id: `shared.basic.0.${key}`, section: 'basic' as const, index: 0, key, lang: 'shared' as const, value, quote: value });
  const own = {
    ...pivot, formInfo: { ...pivot.formInfo, linkedin: 'https://linkedin.example.com/in/ruolan-xu', language: '英语', languageLevel: '熟练（C1）' },
    fields: [...pivot.fields.filter((x) => !['github', 'website'].includes(x.key)), basic('github', 'github.example.com/ruolan-xu')],
    thoughts: [{ id: 't', topic: 'self_evaluation' as const, title: '', text: '先把问题问清楚再动手。', lang: 'zh' as const }],
  };
  const add = (section: FormSection) => ({ token: section, section });
  const adds = (profile: typeof pivot, fields: ScannedField[] = [], lang: 'zh' | 'en' = 'zh') => plan(fields, lang, [add('social'), add('works'), add('self'), add('language')], profile).adds.map((a) => a.section);
  it('资料里有才点；英文表不加语言', () => {
    expect(adds(own as typeof pivot)).toEqual(['social', 'self', 'language']);
    expect(adds({ ...own, formInfo: {}, fields: own.fields.filter((x) => x.key !== 'github'), thoughts: [] } as typeof pivot)).toEqual([]);
    expect(adds(own as typeof pivot, [], 'en')).not.toContain('language');
  });
  it('社交账号：先选平台，选上了才写链接，写完才加下一行', () => {
    const row = (platform: string, link: string) => at('social', 1, [['社交平台', { tag: 'combobox', value: platform }], ['URL / ID', { value: link }]]);
    const go = (platform: string, link: string) => { const p = plan(row(platform, link), 'zh', [add('social')], own as typeof pivot); return [p.got, p.adds.length]; };
    expect(go('', '')).toEqual([[['社交平台', 'GitHub']], 0]);
    expect(go('Github', '')).toEqual([[['URL / ID', 'https://github.example.com/ruolan-xu']], 0]);
    expect(go('Github', 'https://github.example.com/ruolan-xu')).toEqual([[], 1]);
    // 用户自己写的别的平台不动
    expect(go('微信', '')).toEqual([[], 0]);
    expect(pickAutoOption(['微信', '领英', 'Github', '个人网站'], { target: 'basic.socialPlatform', value: 'GitHub' })).toBe('Github');
  });
  it('掌握程度按场合问时往低里对', () => {
    const level = (value: string) => pickAutoOption(['入门', '日常会话', '商务会话', '无障碍沟通', '母语'], { target: 'form.languageLevel', value });
    expect(['一般', '良好', '熟练', '精通', '母语'].map(level)).toEqual(['日常会话', '日常会话', '商务会话', '无障碍沟通', '母语']);
  });
  it('「语言」只在语言能力那一块里认', () => {
    expect(plan([f('语言', { tag: 'combobox' })], 'zh', [], own as typeof pivot).got).toEqual([]);
    expect(plan(at('language', 1, [['语言', { tag: 'combobox' }]]), 'zh', [], own as typeof pivot).got).toEqual([['语言', '英语']]);
  });
});

describe('换个问法也认得出', () => {
  it.each([
    ['Will you now or in the future request a visa sponsorship?*', 'form.usSponsorship'], ['Do you require visa sponsorship?*', 'form.usSponsorship'], ['Are you legally authorized to work in the United States?*', 'form.usWorkAuth'], ['Are you open to relocation for this role? *', 'form.relocate'],
    ['Notice Period or Availability *', 'form.availableFrom'], ['When is the earliest you would want to start working with us?', 'form.availableFrom'], ['国家或地区', 'form.country'], ['奖项/荣誉名称', 'award.award'], ['英语等级', 'form.languageScores'], ['Where are you currently located?', 'basic.city'],
  ])('%s → %s', (label, target) => expect(strictTargets(label).targets).toContain(target));
  it('问打算在哪工作、在不在某地：不当成所在城市', () => {
    for (const q of ['Where do you plan on working from (for the majority of the week)?', 'Are you currently located in SF/NYC or open to relocation?']) expect(strictTargets(q).targets).toEqual([]);
  });
  it('「校内学习成绩」填最高学历的绩点', () => {
    expect(plan([f('校内学习成绩')], 'zh').got).toEqual([['校内学习成绩', '3.85/4.0']]);
  });
  const ask = (label: string, header?: string) => planAutofill({ fields: [f(label, { tag: 'radio', options: ['Yes', 'No'] })], adders: [], header }, { profile: pivot, lang: 'en' }).fills.map((x) => x.value);
  it('签证、工作许可只答美国的：写了别的国家，或看不出是哪国，都不填', () => {
    expect(ask('Are you legally authorized to work in the United States?')).toEqual(['No']);
    expect(ask('Will you require sponsorship to work in the US?')).toEqual(['Yes']);
    expect(ask('Are you authorized to work in Germany?', 'Engineer\nNew York, NY')).toEqual([]);
    expect(ask('Do you require visa sponsorship?')).toEqual([]);
    expect(ask('Do you require visa sponsorship?', 'Analyst\nUnited States')).toEqual(['Yes']);
    expect(ask('Do you require visa sponsorship?', 'Analyst\nSydney, Australia')).toEqual([]);
    expect(ask('Do you require visa sponsorship?', 'Analyst\nNew York, NY')).toEqual(['Yes']);
    // 题目里写着「Yes / No」的不算反着问
    expect(ask('Will you require sponsorship to work in the US? (Yes / No)')).toEqual(['Yes']);
  });
  it('反着问的是非题（NOT、don\'t、without、不需要、无需）：拿不准，不填', () => {
    for (const q of ['Do you NOT require visa sponsorship to work in the US?', "Do you not need sponsorship to work in the United States?", 'Will you never require sponsorship to work in the US?', 'Would you no longer need visa sponsorship to work in the US?', 'Do you require no visa sponsorship to work in the US?',
      "Are you authorized to work in the United States, or don't you have a permit yet?", 'Are you legally authorized to work in the United States without restrictions?', 'Are you willing to relocate if we cannot offer remote work?', "Are you open to relocating, or would you rather not move?"]) {
      expect(strictTargets(q).targets).toEqual([]); expect(ask(q, 'Analyst\nNew York, NY')).toEqual([]);
    }
    const zh = (label: string) => planAutofill({ fields: [f(label, { tag: 'radio', options: ['是', '否'] })], adders: [] }, { profile: pivot, lang: 'zh' }).fills.map((x) => x.value);
    for (const q of ['是否接受不调剂', '是否同意无需调剂', '是否愿意异地工作（不含出差）？', '是否不接受调剂', '不接受调剂']) expect(zh(q)).toEqual([]);
    // 正着问的照旧
    expect([zh('是否接受调剂'), zh('是否服从岗位调剂？'), ask('Do you now or in the future require sponsorship to work in the US?')]).toEqual([['是'], ['是'], ['Yes']]);
  });
  it('外语考试：照写的顺序选；选项带分数线的不选', () => {
    const pick = (options: string[]) => pickAutoOption(options, { target: 'form.languageScores', value: '雅思 7.5，CET-6 602' });
    expect(pick(['CET-4', 'CET-6', '托福'])).toBe('CET-6'); expect(pick(['CET-6', '雅思'])).toBe('雅思'); expect(pick(['CET-6（425 分以上）'])).toBeNull(); expect(pick(['四级/六级'])).toBeNull();
  });
});

it('还空着的必填项：填了的、没标必填的不算，整段都空着的经历不算', () => {
  const fields = [f('First Name*', { required: true, value: 'A' }), f('Salary*', { required: true }), f('Website'), f('Company*', { required: true, section: 'experience', block: 2 }), f('School*', { required: true, section: 'education', block: 3, value: 'X' }), f('Degree*', { required: true, section: 'education', block: 3 })];
  expect(blankRequired({ fields, adders: [] })).toEqual(['Salary', 'Degree']);
});
it('多行框要的是一项资料时，不当成开放题', () => {
  expect(['校内学习成绩', '最高学历学校所在地', '奖项/荣誉名称'].map((t) => isOpenQuestion(t, false))).toEqual([false, false, false]);
  expect(['自我描述', '请说明你的专业', '为什么选择这座城市'].map((t) => isOpenQuestion(t, false))).toEqual([true, true, true]);
});
