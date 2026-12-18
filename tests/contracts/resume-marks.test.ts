// 位置和加粗照原简历读（任务单 21）：导入时记下每行靠右的那一截、加粗的字，排版直接用，不再靠认出来的格子倒推。
// 原文是虚构的，每句都是新写的。
import { describe, expect, it } from 'vitest';
import { boldSpans, entryBold, entryRows, layoutResume, profileForFill, resumeOf, rightCut, startDraft, type Job, type LineMark, type Profile } from '../../src/contracts';
import { typstDoc } from '../../src/resume-pdf/doc';
import { f, profileOf } from '../fixtures/layout-en';

const TEXT = [
  'Mira Castell',
  'Tel.: 555-0199 | Email: mira.c@example.org',
  'EDUCATION',
  'Lakeshore Polytechnic Duluth, MN',
  'M.S. in Applied Statistics, GPA:3.71 08/2024-05/2026',
  'Coursework: Survey Sampling, Bayesian Methods, etc.',
  'EXPERIENCE',
  'Northfield Grain Co. | Analytics Intern Fargo, ND | 06/2023-09/2023',
  '- Rebuilt the weekly silo inventory report in SQL, cutting manual checks from four hours to one.',
  'PROJECTS',
  'Trail Erosion Mapper (R Shiny) Duluth, MN | 01/2025-04/2025',
  '- Combined volunteer photo logs with elevation data to flag eroding trail segments.',
  'SKILLS',
  '- Modeling & Tools: R, Python, SQL, Shiny',
].join('\n');
const L = TEXT.split('\n');
/** 原件上：学校和地点一行、学位和时间一行，地点、时间靠右；公司名加粗，技能的小标题加粗 */
const MARKS: LineMark[] = [
  { bold: ['Mira Castell'] }, {}, { bold: ['EDUCATION'] },
  { right: 'Duluth, MN', bold: ['Lakeshore Polytechnic', 'Duluth, MN'] },
  { right: '08/2024-05/2026' },
  { bold: ['Coursework:'] },
  { bold: ['EXPERIENCE'] },
  { right: 'Fargo, ND | 06/2023-09/2023', bold: ['Northfield Grain Co. |', 'Fargo, ND |'] },
  {}, { bold: ['PROJECTS'] },
  { right: 'Duluth, MN | 01/2025-04/2025', bold: ['Trail Erosion Mapper (R Shiny)', 'Duluth, MN |'] },
  {}, { bold: ['SKILLS'] },
  { bold: ['Modeling & Tools:'] },
];
const FIELDS = [
  f('en', 'basic', 0, 'name', 'Mira Castell'),
  f('shared', 'basic', 0, 'phone', '555-0199', L[1]), f('shared', 'basic', 0, 'email', 'mira.c@example.org', L[1]),
  f('en', 'education', 0, 'school', 'Lakeshore Polytechnic', L[3]), f('en', 'education', 0, 'location', 'Duluth, MN', L[3]),
  f('en', 'education', 0, 'degree', 'M.S.', L[4]), f('en', 'education', 0, 'major', 'Applied Statistics', L[4]), f('en', 'education', 0, 'gpa', '3.71', L[4]),
  f('en', 'education', 0, 'start', '08/2024', L[4]), f('en', 'education', 0, 'end', '05/2026', L[4]),
  f('en', 'education', 0, 'courses', 'Survey Sampling, Bayesian Methods, etc.', L[5]),
  f('en', 'experience', 0, 'company', 'Northfield Grain Co.', L[7]), f('en', 'experience', 0, 'title', 'Analytics Intern', L[7]),
  f('en', 'experience', 0, 'location', 'Fargo, ND', L[7]), f('en', 'experience', 0, 'start', '06/2023', L[7]), f('en', 'experience', 0, 'end', '09/2023', L[7]),
  f('en', 'experience', 0, 'description', L[8]!),
  f('en', 'project', 0, 'name', 'Trail Erosion Mapper (R Shiny)', L[10]), f('en', 'project', 0, 'start', '01/2025', L[10]), f('en', 'project', 0, 'end', '04/2025', L[10]),
  f('en', 'project', 0, 'description', L[11]!),
  f('en', 'skill', 0, 'skills', L[13]!),
];
const plain = profileOf('en', TEXT, FIELDS);
const marked: Profile = { ...plain, resumes: { en: { ...plain.resumes.en!, marks: MARKS } } };
const items = (p: Profile) => layoutResume(p, 'en')!.sections.flatMap((s) => s.items);
const heads = (p: Profile) => items(p).filter((x) => x.kind === 'entry');

describe('经历标题行照原件的位置摆', () => {
  it('绩点和学位写在一行：照原文留在这一行，不另起一行', () => {
    const [school] = heads(marked);
    expect(school).toMatchObject({ org: 'Lakeshore Polytechnic', role: 'M.S. in Applied Statistics, GPA:3.71', date: '08/2024-05/2026', place: 'Duluth, MN' });
    expect(items(marked).map((x) => (x.kind === 'entry' ? '#' : x.text))).not.toContain('3.71');
  });
  it('学校和地点一行、学位和时间一行：地点在第一行右边，时间在第二行右边', () => {
    const [school] = heads(marked);
    expect(entryRows(school as never, 'en')).toMatchObject({ split: true, right: [['place'], ['date']] });
  });
  it('项目名后面靠右的「城市 | 时间」：地点没认成任何一格，照样放右边，和项目名同一行', () => {
    const project = heads(marked)[2]!;
    expect(project).toMatchObject({ org: 'Trail Erosion Mapper (R Shiny)', role: '', place: 'Duluth, MN', date: '01/2025-04/2025', rsep: '|' });
    expect(entryRows(project as never, 'en')).toMatchObject({ split: false, right: [['place', 'date'], []] });
  });
  it('公司 | 职位 和右边的「城市 | 时间」：职位留在公司那一行', () => {
    const job = heads(marked)[1]!;
    expect(job).toMatchObject({ org: 'Northfield Grain Co.', sep: '|', role: 'Analytics Intern', place: 'Fargo, ND', date: '06/2023-09/2023', rsep: '|' });
    expect(entryRows(job as never, 'en')).toMatchObject({ split: false, right: [['place', 'date'], []] });
  });
  it('没读到原件位置的（粘贴的、以前导入的）：一行写完的标题行照样摆一行，不按英文习惯把第二格挪到下一行', () => {
    const job = heads(plain)[1]!;
    expect(entryRows(job as never, 'en').split).toBe(false);
    expect(heads(plain)[0]).toMatchObject({ role: 'M.S. in Applied Statistics, GPA:3.71' });
  });
});

describe('加粗照原件', () => {
  it('原件上加粗的小标题照样加粗；没读到的照规则只加粗行首小标题', () => {
    const courses = items(marked).find((x) => x.kind !== 'entry' && x.text.startsWith('Coursework'))!;
    expect(courses).toMatchObject({ bold: ['Coursework:'] });
    const skill = items(marked).find((x) => x.kind === 'bullet' && x.text.startsWith('Modeling'))!;
    expect(skill).toMatchObject({ bold: ['Modeling & Tools:'] });
    expect(items(plain).find((x) => x.kind !== 'entry' && x.text.startsWith('Coursework'))).not.toHaveProperty('bold');
  });
  it('boldSpans：照原件的几段；原件这一行没加粗就不加粗；改过的句子里原来的字不在了，照规则认小标题', () => {
    expect(boldSpans('数据管道建设：每晚汇总', ['数据管道建设'])).toEqual([[0, 6]]);
    expect(boldSpans('A note on R and Python', ['R', 'Python'])).toEqual([[10, 11], [16, 22]]);
    expect(boldSpans('Tools: R, Python', [])).toEqual([]);
    expect(boldSpans('Stack: R, Python', ['Tools:'])).toEqual([[0, 'Stack:'.length]]);
    expect(boldSpans('Tools: R, Python')).toEqual([[0, 'Tools:'.length]]);
    expect(boldSpans('https://example.org/mira', ['https://example.org/mira'])).toEqual([]);
  });
  it('经历标题行：哪一格加粗照原件（学校和地点加粗、学位和时间不加粗）', () => {
    const [school, job, project] = heads(marked);
    expect(entryBold(school as never, 'en')).toMatchObject({ org: true, role: false, place: true, date: false });
    // 「Fargo, ND |」加粗、时间不加粗：中间的「|」跟着前面的地点
    expect(entryBold(job as never, 'en')).toMatchObject({ org: true, role: false, place: true, date: false, rsep: true });
    expect(entryBold(project as never, 'en')).toMatchObject({ org: true, place: true, date: false });
  });
  it('经历标题行没读到原件加粗的：照模板，名称加粗；中文同一行的第二格和分隔符也加粗', () => {
    expect(entryBold(heads(plain)[1] as never, 'en')).toEqual({ org: true, role: false, sep: false, date: false, place: false, rsep: false });
    expect(entryBold({ org: '东湖大学', role: '软件工程', sep: '｜', date: '2024.09', layout: { split: false } }, 'zh')).toMatchObject({ org: true, role: true, sep: true, date: false });
  });
  it('原件读到的行数和存的字对不上：位置、加粗都不用，照认出来的格子排', () => {
    const off: Profile = { ...plain, resumes: { en: { ...plain.resumes.en!, marks: MARKS.slice(1) } } };
    expect(items(off).find((x) => x.kind !== 'entry' && x.text.startsWith('Coursework'))).not.toHaveProperty('bold');
  });
});

it('填网申：学位那一行带着的绩点拆成绩点那一格，学位、专业照旧', () => {
  const doc = startDraft(marked, 'en').doc;
  const job: Job = { id: 'j', company: '', role: '', lang: 'en', jd: { id: 'jd:j', kind: 'jd', lang: 'en', text: 'role', url: '' }, interviewNotes: [], stage: 'collected', createdAt: '2026-12-17',
    resumeFile: { id: 'final', name: 'final.pdf', type: 'application/pdf' }, finalResume: { doc, basis: 'x', fileId: 'final', savedAt: '' } };
  const edu = Object.fromEntries(profileForFill(marked, 'en', job).fields.filter((x) => x.section === 'education' && x.index === 0 && x.id.startsWith('final.')).map((x) => [x.key, x.value]));
  expect(edu).toMatchObject({ school: 'Lakeshore Polytechnic', degree: 'M.S.', major: 'Applied Statistics', gpa: '3.71', start: '08/2024', end: '05/2026', location: 'Duluth, MN' });
});

it('职位在上、公司在下：时间跟着职位那一行，地点跟着公司那一行，和原件一样', () => {
  const text = ['Ada Brook', 'EXPERIENCE', 'Lab Assistant June 2024 – Present', 'Marsh Ridge University Elk Falls, OR', '- Calibrated the soil sensors each week'].join('\n');
  const t = text.split('\n');
  const p0 = profileOf('en', text, [f('en', 'basic', 0, 'name', 'Ada Brook'),
    f('en', 'experience', 0, 'title', 'Lab Assistant', t[2]), f('en', 'experience', 0, 'start', 'June 2024', t[2]), f('en', 'experience', 0, 'end', 'Present', t[2]),
    f('en', 'experience', 0, 'company', 'Marsh Ridge University', t[3]), f('en', 'experience', 0, 'location', 'Elk Falls, OR', t[3]), f('en', 'experience', 0, 'description', t[4]!)]);
  const p: Profile = { ...p0, resumes: { en: { ...p0.resumes.en!, marks: [{}, {}, { right: 'June 2024 – Present' }, { right: 'Elk Falls, OR' }, {}] } } };
  const head = heads(p)[0]!;
  expect(entryRows(head as never, 'en')).toMatchObject({ first: 'role', split: true, right: [['date'], ['place']] });
});

describe('地点写在公司名里面的，不拆出来放右边（2026-12-17，公开简历「成都某某有限公司」被拆成「某某有限公司 ⟶ 成都」）', () => {
  const text = ['葛青禾', '工作经历', '宁波潮屿物流科技有限公司', '职位：数据分析实习生', '- 每周核对三个仓的出入库流水', '汐岸（厦门）软件有限公司', '职位：测试实习生', '- 给结算模块补了四十条回归用例', '澜溪数据 杭州', '职位：运营实习生', '- 整理商家工单的分类口径'].join('\n');
  const rows = text.split('\n');
  const profile = profileOf('zh', text, [
    f('zh', 'basic', 0, 'name', '葛青禾'),
    f('zh', 'experience', 0, 'company', rows[2]!), f('zh', 'experience', 0, 'location', '宁波', rows[2]), f('zh', 'experience', 0, 'title', '数据分析实习生', rows[3]), f('zh', 'experience', 0, 'description', rows[4]!),
    f('zh', 'experience', 1, 'company', rows[5]!), f('zh', 'experience', 1, 'location', '厦门', rows[5]), f('zh', 'experience', 1, 'title', '测试实习生', rows[6]), f('zh', 'experience', 1, 'description', rows[7]!),
    f('zh', 'experience', 2, 'company', '澜溪数据', rows[8]), f('zh', 'experience', 2, 'location', '杭州', rows[8]), f('zh', 'experience', 2, 'title', '运营实习生', rows[9]), f('zh', 'experience', 2, 'description', rows[10]!),
  ]);
  it('紧贴着名称的字、括号里的地点留在名称里；隔着空格单独写的地点照旧放右边', () => {
    const got = layoutResume(profile, 'zh')!.sections.flatMap((s) => s.items).filter((x) => x.kind === 'entry');
    expect(got.map((x) => [x.org, x.place])).toEqual([['宁波潮屿物流科技有限公司', undefined], ['汐岸（厦门）软件有限公司', undefined], ['澜溪数据', '杭州']]);
  });
});

describe('没认成经历标题的行，原件上靠右的那一截也照样放右边（任务单 22：同一份简历两次识别不一样，不该影响左右位置）', () => {
  const text = ['葛青禾', '教育背景', '北岸理工大学 统计学 本科', '校园经历', '校广播站编辑部 2023.03 – 2024.06', '- 每周编两期午间节目的稿子', '证书', '普通话二级甲等 2024.05'].join('\n');
  const base = profileOf('zh', text, [f('zh', 'basic', 0, 'name', '葛青禾'), f('zh', 'education', 0, 'school', '北岸理工大学', '北岸理工大学 统计学 本科'), f('zh', 'education', 0, 'major', '统计学', '北岸理工大学 统计学 本科'), f('zh', 'education', 0, 'degree', '本科', '北岸理工大学 统计学 本科')]);
  const profile: Profile = { ...base, resumes: { zh: { ...base.resumes.zh!, marks: [{}, {}, {}, {}, { right: '2023.03 – 2024.06' }, {}, {}, { right: '2024.05' }] } } };
  const lines = () => layoutResume(profile, 'zh')!.sections.flatMap((s) => s.items);
  it('普通行记下靠右的那一截，字照旧是整行', () => {
    expect(lines().flatMap((x) => (x.kind === 'entry' ? [] : [[x.text, x.right]]))).toEqual([['校广播站编辑部 2023.03 – 2024.06', '2023.03 – 2024.06'], ['每周编两期午间节目的稿子', undefined], ['普通话二级甲等 2024.05', '2024.05']]);
  });
  it('rightCut：末尾还是那一截才算；改掉了、左边没字了就照平常排', () => {
    expect(rightCut('校广播站编辑部 2023.03 – 2024.06', '2023.03 – 2024.06')).toBe(8);
    expect(rightCut('校广播站编辑部 2023.03 – 2025.01', '2023.03 – 2024.06')).toBe(-1);
    expect(rightCut('2023.03 – 2024.06', '2023.03 – 2024.06')).toBe(-1);
    expect(rightCut('校广播站编辑部', undefined)).toBe(-1);
  });
  it('导出的 PDF：左边的字和靠右的那一截分开给排版，加粗各算各的', () => {
    const marked: Profile = { ...profile, resumes: { zh: { ...profile.resumes.zh!, marks: [{}, {}, {}, {}, { right: '2023.03 – 2024.06', bold: ['校广播站编辑部'] }, {}, {}, { right: '2024.05' }] } } };
    const row = typstDoc(resumeOf(marked, 'zh')).sections[1]!.items[0]!;
    expect(row).toMatchObject({ kind: 'text', segs: [{ bold: true }], tail: [{ bold: false }] });
    expect(JSON.stringify(row)).toContain('2024.06');
    expect(typstDoc(resumeOf(marked, 'zh')).sections[1]!.items[1]).toMatchObject({ tail: [] });
  });
});

describe('时间旁边的字不是地点、下一行靠右的才是地点：两截都留着（2026-12-17，公开简历里「中国昆山」没印出来）', () => {
  const rows = ['葛青禾', '教育背景', '北岸理工大学 20**（预计毕业）', '理学学士：统计学 宁波', '- 绩点 3.6/4.0'];
  const base = profileOf('zh', rows.join('\n'), [
    f('zh', 'basic', 0, 'name', '葛青禾'), f('zh', 'education', 0, 'school', '北岸理工大学', rows[2]), f('zh', 'education', 0, 'end', '20**', rows[2]),
    f('zh', 'education', 0, 'degree', '理学学士', rows[3]), f('zh', 'education', 0, 'major', '统计学', rows[3]), f('zh', 'education', 0, 'location', '宁波', rows[3]), f('zh', 'education', 0, 'note', rows[4]!),
  ]);
  const profile: Profile = { ...base, resumes: { zh: { ...base.resumes.zh!, marks: [{}, {}, { right: '20**（预计毕业）' }, { right: '宁波' }, {}] } } };
  it('「（预计毕业）」算回时间，地点用下一行的', () => {
    const [school] = layoutResume(profile, 'zh')!.sections.flatMap((s) => s.items).filter((x) => x.kind === 'entry');
    expect(school).toMatchObject({ org: '北岸理工大学', date: '20**（预计毕业）', place: '宁波' });
  });
});
