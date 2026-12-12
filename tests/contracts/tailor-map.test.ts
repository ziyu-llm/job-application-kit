// 改简历页按字段排版：改动对到字段、位置说明、字段按改动切段。数据都是虚构的。
import { describe, expect, it } from 'vitest';
import { changeLocationLabel, changeSpotLabel, descriptionLines, fieldSegments, mapChangesToFields, sectionHeadings, withoutBullet, type Profile, type ProfileField } from '../../src/contracts';

const text = `陈可
电话：137-0000-4096 ｜ 邮箱：ke.chen@example.com

教育背景
北岭大学 统计学 硕士 2024.09 – 2026.06
主修课程：回归分析、时间序列、因果推断
北岭大学 数学与应用数学 本科 2020.09 – 2024.06

实习经历
青禾数据 数据分析实习生 2025.05 – 2025.08
- 负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验
- 搭建 Tableau 看板，供运营组内部每周复盘使用

项目经历
共享单车调度分析 2025.03 – 2025.06
- 我负责数据清洗和可视化部分

专业技能
SQL、Python、pandas`;

const f = (section: ProfileField['section'], index: number, key: string, value: string, quote = value, lang: ProfileField['lang'] = 'zh'): ProfileField =>
  ({ id: `${lang}.${section}.${index}.${key}`, section, index, key, value, lang, quote });

const profile: Pick<Profile, 'resumes' | 'fields'> = {
  resumes: { zh: { lang: 'zh', text, origin: 'paste', warnings: [], importedAt: '2026-11-19T00:00:00.000Z' } },
  fields: [
    f('basic', 0, 'name', '陈可'),
    f('basic', 0, 'email', 'ke.chen@example.com', '邮箱：ke.chen@example.com', 'shared'),
    // 两段教育经历的学校同名：quote 是整行，才分得开
    f('education', 0, 'school', '北岭大学', '北岭大学 统计学 硕士 2024.09 – 2026.06'),
    f('education', 0, 'degree', '硕士', '北岭大学 统计学 硕士 2024.09 – 2026.06'),
    f('education', 0, 'courses', '回归分析、时间序列、因果推断', '主修课程：回归分析、时间序列、因果推断'),
    f('education', 1, 'school', '北岭大学', '北岭大学 数学与应用数学 本科 2020.09 – 2024.06'),
    f('education', 1, 'degree', '本科', '北岭大学 数学与应用数学 本科 2020.09 – 2024.06'),
    f('experience', 0, 'company', '青禾数据', '青禾数据 数据分析实习生 2025.05 – 2025.08'),
    f('experience', 0, 'description', '- 负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验\n- 搭建 Tableau 看板，供运营组内部每周复盘使用'),
    f('project', 0, 'name', '共享单车调度分析', '共享单车调度分析 2025.03 – 2025.06'),
    f('project', 0, 'description', '我负责数据清洗和可视化部分', '- 我负责数据清洗和可视化部分'),
    f('skill', 0, 'skills', 'SQL、Python、pandas'),
    f('education', 0, 'school', 'Beiling University', 'Beiling University', 'en'),
  ],
};

describe('mapChangesToFields', () => {
  it('带「- 」的整行对到 description，位置去掉列表符号', () => {
    const before = '- 负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验';
    const map = mapChangesToFields(profile, 'zh', [{ id: 'c1', before }]);
    const spot = map.spots.c1!;
    expect(spot).toMatchObject({ fieldId: 'zh.experience.0.description', section: 'experience', index: 0, key: 'description' });
    const value = profile.fields.find((x) => x.id === spot.fieldId)!.value;
    expect(value.slice(spot.start, spot.end)).toBe('负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验');
    expect(map.unplaced).toEqual([]);
  });

  it('句子中间的一段也能对上；字段 value 不带「- 」而原文带也行', () => {
    const map = mapChangesToFields(profile, 'zh', [{ id: 'a', before: '时间序列、因果推断' }, { id: 'b', before: '- 我负责数据清洗和可视化部分' }]);
    expect(map.spots.a).toMatchObject({ fieldId: 'zh.education.0.courses', start: 5, end: 14 });
    expect(map.spots.b).toMatchObject({ fieldId: 'zh.project.0.description', start: 0, end: 13 });
  });

  it('同名学校按所在行分开：「本科」那一行的学校对到第 2 段教育经历', () => {
    const map = mapChangesToFields(profile, 'zh', [{ id: 'c', before: '本科' }]);
    expect(map.spots.c).toMatchObject({ section: 'education', index: 1, key: 'degree' });
  });

  it('原文和字段里都找不到的进 unplaced，不猜；跨两段的不进字段，按原文位置进 lines', () => {
    const across = '可视化部分\n\n专业技能';
    const map = mapChangesToFields(profile, 'zh', [{ id: 'x', before: across }, { id: 'y', before: '原文里没有的话' }]);
    expect(map.spots).toEqual({});
    expect(map.unplaced).toEqual(['y']);
    expect(map.lines).toHaveLength(1);
    expect(map.lines[0]).toMatchObject({ place: { kind: 'after', section: 'project', index: 0 }, spots: [{ changeId: 'x' }] });
  });

  it('只看这种语言和 shared 的字段；没有这种语言的简历时全部 unplaced', () => {
    expect(mapChangesToFields(profile, 'zh', [{ id: 'e', before: 'ke.chen@example.com' }]).spots.e?.fieldId).toBe('shared.basic.0.email');
    expect(mapChangesToFields(profile, 'en', [{ id: 'z', before: '北岭大学' }]).unplaced).toEqual(['z']);
  });

  it('被几个字段包住时取最短的', () => {
    const p = { ...profile, fields: [...profile.fields, f('experience', 0, 'title', '数据分析实习生', '青禾数据 数据分析实习生 2025.05 – 2025.08')] };
    expect(mapChangesToFields(p, 'zh', [{ id: 't', before: '分析实习' }]).spots.t?.key).toBe('title');
  });
});

describe('mapChangesToFields：PDF 折行和手改过的字段（2026-11-23 真插件里改动全掉进「其它改动」）', () => {
  // PDF 读出来的原文在句子中间折了行；模型拆字段时把它接回去了
  const wrapped = `林晓
实习经历
远帆科技 数据工程实习生 2025.05 – 2025.11
- 气象数据接入与清洗：用Python与SQL编写定时同步任务，统一时区和单位后写入仓
库，保证常用字段十分钟内可查；
- 读数校验：为空值、跳变和重复上报设定阈值`;
  const joined = '- 气象数据接入与清洗：用Python与SQL编写定时同步任务，统一时区和单位后写入仓库，保证常用字段十分钟内可查；\n- 读数校验：为空值、跳变和重复上报设定阈值';
  const p: Pick<Profile, 'resumes' | 'fields'> = {
    resumes: { zh: { lang: 'zh', text: wrapped, origin: 'pdf', warnings: [], importedAt: '2026-11-23T00:00:00.000Z' } },
    fields: [
      f('experience', 0, 'company', '远帆科技', '远帆科技 数据工程实习生 2025.05 – 2025.11'),
      f('experience', 0, 'description', joined),
      f('skill', 0, 'skills', 'SQL、Python、Airflow', 'SQL、Python、pandas'), // 用户手改过：value 不在原文里
    ],
  };

  it('原文折了行、字段把句子接回去了，照样对上；位置按字段 value 算', () => {
    const before = '- 气象数据接入与清洗：用Python与SQL编写定时同步任务，统一时区和单位后写入仓\n库，保证常用字段十分钟内可查；';
    const map = mapChangesToFields(p, 'zh', [{ id: 'w', before }]);
    expect(map.unplaced).toEqual([]);
    const spot = map.spots.w!;
    expect(spot.fieldId).toBe('zh.experience.0.description');
    expect(joined.slice(spot.start, spot.end)).toBe('气象数据接入与清洗：用Python与SQL编写定时同步任务，统一时区和单位后写入仓库，保证常用字段十分钟内可查；');
  });

  it('before 里没有换行、原文里有，也对上', () => {
    const map = mapChangesToFields(p, 'zh', [{ id: 'x', before: '统一时区和单位后写入仓库' }]);
    expect(map.spots.x).toMatchObject({ key: 'description' });
    expect(joined.slice(map.spots.x!.start, map.spots.x!.end)).toBe('统一时区和单位后写入仓库');
  });

  it('字段被用户手改过、原文里找不到时，直接在字段里找', () => {
    const map = mapChangesToFields(p, 'zh', [{ id: 's', before: 'Airflow' }]);
    expect(map.spots.s).toMatchObject({ fieldId: 'zh.skill.0.skills', start: 11, end: 18 });
  });

  it('跨了公司那一行和第一条 bullet 的，不进字段，画在这段实习之后', () => {
    const map = mapChangesToFields(p, 'zh', [{ id: 'y', before: '2025.11\n- 气象数据' }]);
    expect(map.spots).toEqual({});
    expect(map.unplaced).toEqual([]);
    expect(map.lines).toHaveLength(1);
    expect(map.lines[0]!.place).toEqual({ kind: 'after', section: 'experience', index: 0 });
  });
});

describe('mapChangesToFields：对不到字段的改动标在简历上原来的位置（2026-11-23 产品负责人：不要单列「其它改动」）', () => {
  // 虚构的英文简历。分段标题、求职意向那一行都没有拆成字段；「Python」在好几处出现
  const en = `Ke CHEN
ke.chen@example.com | github.com/kechen-demo

Objective: Data analyst roles where Python and SQL meet product questions

EDUCATION & HONORS
Beiling University                                    Sep 2024 - Jun 2026
M.Sc. in Statistics, GPA: 3.8
Courses: Regression, Time Series, Causal Inference

PROFESSIONAL EXPERIENCE
Qinghe Data, Data Analyst Intern                      May 2025 - Aug 2025
• Analyzed 3 A/B tests for the membership growth team using Python
• Built a Tableau dashboard used in weekly reviews

LEADERSHIP EXPERIENCE
Beiling Data Club, Vice President                     Sep 2023 - Jun 2024
• Organized 6 workshops on SQL

SKILLS
- Languages: Python, SQL
Fluent in English and Mandarin`;
  const e = (section: ProfileField['section'], index: number, key: string, value: string, quote = value, lang: ProfileField['lang'] = 'en') => f(section, index, key, value, quote, lang);
  const p: Pick<Profile, 'resumes' | 'fields'> = {
    resumes: { en: { lang: 'en', text: en, origin: 'pdf', warnings: [], importedAt: '2026-11-23T00:00:00.000Z' } },
    fields: [
      e('basic', 0, 'name', 'Ke CHEN'),
      e('basic', 0, 'email', 'ke.chen@example.com', 'ke.chen@example.com', 'shared'),
      e('education', 0, 'school', 'Beiling University', 'Beiling University                                    Sep 2024 - Jun 2026'),
      e('education', 0, 'degree', 'M.Sc.', 'M.Sc. in Statistics, GPA: 3.8'),
      e('education', 0, 'major', 'Statistics', 'M.Sc. in Statistics, GPA: 3.8'),
      e('education', 0, 'gpa', '3.8', 'M.Sc. in Statistics, GPA: 3.8'),
      e('education', 0, 'courses', 'Regression, Time Series, Causal Inference'),
      e('experience', 0, 'company', 'Qinghe Data', 'Qinghe Data, Data Analyst Intern                      May 2025 - Aug 2025'),
      e('experience', 0, 'description', '• Analyzed 3 A/B tests for the membership growth team using Python\n• Built a Tableau dashboard used in weekly reviews'),
      e('experience', 1, 'company', 'Beiling Data Club', 'Beiling Data Club, Vice President                     Sep 2023 - Jun 2024'),
      e('experience', 1, 'description', '• Organized 6 workshops on SQL'),
      e('skill', 0, 'skills', 'Python, SQL', 'Languages: Python, SQL'),
    ],
  };
  const lineText = (line: { start: number; end: number }) => en.slice(line.start, line.end);

  it('分段标题：画在那一段标题的位置上，不进 unplaced', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'h', before: 'EDUCATION & HONORS' }]);
    expect(map.spots).toEqual({});
    expect(map.unplaced).toEqual([]);
    expect(map.lines).toEqual([{ start: en.indexOf('EDUCATION &'), end: en.indexOf('EDUCATION &') + 18, place: { kind: 'heading', section: 'education' }, spots: [{ changeId: 'h', start: 0, end: 18 }] }]);
    expect(changeLocationLabel(p, 'en', map, 'h')).toBe('教育经历这一段的标题');
  });

  it('只改标题里的几个词：给出整行，改动是其中一段，能直接交给 fieldSegments', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'h', before: '& HONORS' }]);
    const line = map.lines[0]!;
    expect(lineText(line)).toBe('EDUCATION & HONORS');
    expect(line.place).toEqual({ kind: 'heading', section: 'education' });
    expect(fieldSegments(lineText(line), line.spots)).toEqual([{ text: 'EDUCATION ', changeId: null }, { text: '& HONORS', changeId: 'h' }]);
  });

  it('各段的标题各归各的：实习、技能', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'a', before: 'PROFESSIONAL EXPERIENCE' }, { id: 'b', before: 'SKILLS' }]);
    expect(map.lines.map((line) => [lineText(line), line.place])).toEqual([
      ['PROFESSIONAL EXPERIENCE', { kind: 'heading', section: 'experience' }],
      ['SKILLS', { kind: 'heading', section: 'skill' }],
    ]);
  });

  it('同一类里的小标题（上下两段都拆成了实习）不算这一段的标题，画在上一条经历之后', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'l', before: 'LEADERSHIP EXPERIENCE' }]);
    expect(map.lines[0]!.place).toEqual({ kind: 'after', section: 'experience', index: 0 });
    expect(changeLocationLabel(p, 'en', map, 'l')).toBe('实习经历，Qinghe Data 之后的一行');
  });

  it('没拆成字段的一行（求职意向）：画在它前面那个字段所在的那一条之后；到处都有的「Python」不当路标', () => {
    const before = 'Objective: Data analyst roles where Python and SQL meet product questions';
    const map = mapChangesToFields(p, 'en', [{ id: 'o', before }]);
    expect(map.lines).toEqual([{ start: en.indexOf(before), end: en.indexOf(before) + before.length, place: { kind: 'after', section: 'basic', index: 0 }, spots: [{ changeId: 'o', start: 0, end: before.length }] }]);
    expect(changeLocationLabel(p, 'en', map, 'o')).toBe('基本信息 之后的一行');
  });

  it('后面不是紧跟着字段的行不算标题：求职意向那一行后面隔着真正的标题', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'o', before: 'Objective: Data analyst roles' }]);
    expect(map.lines[0]!.place.kind).toBe('after');
  });

  it('最后一行（没拆成字段）、比字段多出「Languages:」的一行：都画在技能之后；行首的列表符号不算进这一行', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'z', before: 'Fluent in English and Mandarin' }, { id: 's', before: '- Languages: Python, SQL' }]);
    expect(map.lines.map((line) => [lineText(line), line.place])).toEqual([
      ['Languages: Python, SQL', { kind: 'after', section: 'skill', index: 0 }],
      ['Fluent in English and Mandarin', { kind: 'after', section: 'skill', index: 0 }],
    ]);
  });

  it('跨了同一段里几个字段的一整行（学位、专业、绩点）：画在这段教育经历之后', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'g', before: 'M.Sc. in Statistics, GPA: 3.8' }]);
    expect(map.spots).toEqual({});
    expect(map.lines[0]!.place).toEqual({ kind: 'after', section: 'education', index: 0 });
  });

  it('在所有字段之前的一行：画在纸的最前面；同一行上的两条改动合在一起，按先后排', () => {
    const top = { ...p, resumes: { en: { ...p.resumes.en!, text: `RESUME (updated Nov 2026)\n${en}` } } };
    const map = mapChangesToFields(top, 'en', [{ id: 'b', before: '(updated Nov 2026)' }, { id: 'a', before: 'RESUME' }]);
    expect(map.lines).toEqual([{ start: 0, end: 25, place: { kind: 'top' }, spots: [{ changeId: 'a', start: 0, end: 6 }, { changeId: 'b', start: 7, end: 25 }] }]);
    expect(changeLocationLabel(top, 'en', map, 'a')).toBe('简历开头');
  });

  it('一个字段都没拆出来时，原文里有的改动全部按先后进 lines（top），不进 unplaced', () => {
    const map = mapChangesToFields({ ...p, fields: [] }, 'en', [{ id: 'b', before: 'SKILLS' }, { id: 'a', before: 'EDUCATION & HONORS' }]);
    expect(map.unplaced).toEqual([]);
    expect(map.lines.map((line) => [line.spots[0]!.changeId, line.place.kind])).toEqual([['a', 'top'], ['b', 'top']]);
  });

  it('落在字段上的改动不受影响；位置说明两种都能给，找不到的给 null', () => {
    const map = mapChangesToFields(p, 'en', [{ id: 'c', before: 'Time Series' }, { id: 'h', before: 'SKILLS' }, { id: 'n', before: 'not in the resume' }]);
    expect(map.spots.c).toMatchObject({ fieldId: 'en.education.0.courses' });
    expect(changeLocationLabel(p, 'en', map, 'c')).toBe('教育经历，Beiling University，M.Sc.');
    expect(changeLocationLabel(p, 'en', map, 'h')).toBe('专业技能这一段的标题');
    expect(changeLocationLabel(p, 'en', map, 'n')).toBeNull();
    expect(map.unplaced).toEqual(['n']);
  });
});

describe('changeSpotLabel', () => {
  it('教育写学校和学历，实习写公司，项目写名字，技能只写分组名', () => {
    expect(changeSpotLabel(profile, 'zh', { section: 'education', index: 0 })).toBe('教育经历，北岭大学，硕士');
    expect(changeSpotLabel(profile, 'zh', { section: 'experience', index: 0 })).toBe('实习经历，青禾数据');
    expect(changeSpotLabel(profile, 'zh', { section: 'project', index: 0 })).toBe('项目经历，共享单车调度分析');
    expect(changeSpotLabel(profile, 'zh', { section: 'skill', index: 0 })).toBe('专业技能');
    expect(changeSpotLabel(profile, 'en', { section: 'education', index: 0 })).toBe('教育经历，Beiling University');
  });
});

describe('fieldSegments / withoutBullet', () => {
  it('按改动切段，没改的照原样', () => {
    expect(fieldSegments('回归分析、时间序列、因果推断', [{ changeId: 'a', start: 5, end: 14 }])).toEqual([
      { text: '回归分析、', changeId: null }, { text: '时间序列、因果推断', changeId: 'a' },
    ]);
    expect(fieldSegments('abc', [])).toEqual([{ text: 'abc', changeId: null }]);
  });

  it('重叠或越界的改动跳过，不弄乱文字', () => {
    const segs = fieldSegments('abcdef', [{ changeId: 'a', start: 1, end: 4 }, { changeId: 'b', start: 2, end: 5 }, { changeId: 'c', start: 5, end: 9 }]);
    expect(segs.map((s) => s.text).join('')).toBe('abcdef');
    expect(segs.filter((s) => s.changeId).map((s) => s.changeId)).toEqual(['a']);
  });

  it('只去掉行首列表符号', () => {
    expect(withoutBullet('- 负责 A/B 测试 - 设计实验')).toBe('负责 A/B 测试 - 设计实验');
    expect(withoutBullet('• 搭建看板')).toBe('搭建看板');
    expect(withoutBullet('A/B 测试')).toBe('A/B 测试');
  });
});

describe('description 分行：带列表符号的是 bullet，不带的是普通一段', () => {
  const show = (value: string) => descriptionLines(value).map((line) => [value.slice(line.start, line.end), line.bullet]);

  it('项目概览、技术栈不带「- 」，是普通一段；后面带「- 」的才是 bullet，顺序不变', () => {
    const value = '项目概览：基于 Python 构建门店客流预测流程\n技术栈：Python、pandas\n- 特征工程：整理统一特征表\n• 交付：按周输出预测';
    expect(show(value)).toEqual([
      ['项目概览：基于 Python 构建门店客流预测流程', false],
      ['技术栈：Python、pandas', false],
      ['特征工程：整理统一特征表', true],
      ['交付：按周输出预测', true],
    ]);
  });

  it('整段没有一行带列表符号（粘贴的文字、旧数据），照旧每行都是 bullet', () => {
    expect(show('负责数据清洗\n搭建看板')).toEqual([['负责数据清洗', true], ['搭建看板', true]]);
  });

  it('空行跳过；位置不含行首的符号和空白；句子中间的「-」不算列表符号', () => {
    const value = '\n  - 清洗 2024-2025 年订单\r\n\n概览：A - B 对照';
    expect(show(value)).toEqual([['清洗 2024-2025 年订单', true], ['概览：A - B 对照', false]]);
    expect(descriptionLines(value)[0]).toEqual({ start: 5, end: 21, bullet: true });
  });

  it('空字符串没有行', () => {
    expect(descriptionLines('')).toEqual([]);
  });
});

describe('sectionHeadings：每一段在简历原文里写的标题（任务单 06）', () => {
  it('中文：标题照原文，包括不常见的写法（「教育背景」「实习经历」「项目经历」「专业技能」）', () => {
    expect(sectionHeadings(profile, 'zh')).toEqual({ education: '教育背景', experience: '实习经历', project: '项目经历', skill: '专业技能' });
  });

  it('原文写「实践经历」「个人技能：」：照原文，不换成统一叫法；标题末尾的冒号去掉', () => {
    const own = text.replace('实习经历', '实践经历').replace('专业技能', '个人技能：');
    const p: Pick<Profile, 'resumes' | 'fields'> = { ...profile, resumes: { zh: { ...profile.resumes.zh!, text: own } } };
    expect(sectionHeadings(p, 'zh')).toMatchObject({ experience: '实践经历', skill: '个人技能' });
  });

  it('标题带编号：照原文显示，编号也留着', () => {
    const own = text.replace('实习经历', '2. 实践经历').replace('教育背景', '（1）教育背景').replace('专业技能', '4、专业技能');
    const p: Pick<Profile, 'resumes' | 'fields'> = { ...profile, resumes: { zh: { ...profile.resumes.zh!, text: own } } };
    expect(sectionHeadings(p, 'zh')).toMatchObject({ experience: '2. 实践经历', education: '（1）教育背景', skill: '4、专业技能' });
  });

  it('标题后面括号里带年份：照原文显示', () => {
    const own = text.replace('项目经历', '项目经历（2024–2026）');
    const p: Pick<Profile, 'resumes' | 'fields'> = { ...profile, resumes: { zh: { ...profile.resumes.zh!, text: own } } };
    expect(sectionHeadings(p, 'zh').project).toBe('项目经历（2024–2026）');
  });

  it('英文：大写标题、带「&」的标题照原文；同一类里的第二个小标题不算', () => {
    const en = `Yan LIU
yan.liu@example.com

EDUCATION & HONORS
Harbor University    Sep 2024 - Jun 2026
M.Sc. in Applied Statistics

WORK EXPERIENCE
Lantern Labs, Data Intern    Jun 2025 - Aug 2025
• Cleaned 2 million rows of sensor logs

CAMPUS EXPERIENCE
Harbor Chess Society, Treasurer    Sep 2023 - Jun 2024
• Kept the club budget

TECHNICAL SKILLS
Python, R, SQL`;
    const e = (section: ProfileField['section'], index: number, key: string, value: string, quote = value) => f(section, index, key, value, quote, 'en');
    const p: Pick<Profile, 'resumes' | 'fields'> = {
      resumes: { en: { lang: 'en', text: en, origin: 'pdf', warnings: [], importedAt: '2026-12-10T00:00:00.000Z' } },
      fields: [
        e('basic', 0, 'name', 'Yan LIU'),
        e('education', 0, 'school', 'Harbor University', 'Harbor University    Sep 2024 - Jun 2026'),
        e('education', 0, 'degree', 'M.Sc.', 'M.Sc. in Applied Statistics'),
        e('experience', 0, 'company', 'Lantern Labs', 'Lantern Labs, Data Intern    Jun 2025 - Aug 2025'),
        e('experience', 0, 'description', '• Cleaned 2 million rows of sensor logs'),
        e('experience', 1, 'company', 'Harbor Chess Society', 'Harbor Chess Society, Treasurer    Sep 2023 - Jun 2024'),
        e('experience', 1, 'description', '• Kept the club budget'),
        e('skill', 0, 'skills', 'Python, R, SQL'),
      ],
    };
    expect(sectionHeadings(p, 'en')).toEqual({ education: 'EDUCATION & HONORS', experience: 'WORK EXPERIENCE', skill: 'TECHNICAL SKILLS' });
  });

  it('原文没有小标题：这一段不给标题（界面退回统一叫法）', () => {
    const bare = text.replace('教育背景\n', '').replace('\n项目经历', '');
    const p: Pick<Profile, 'resumes' | 'fields'> = { ...profile, resumes: { zh: { ...profile.resumes.zh!, text: bare } } };
    const headings = sectionHeadings(p, 'zh');
    expect(headings.education).toBeUndefined();
    expect(headings.project).toBeUndefined();
    expect(headings).toMatchObject({ experience: '实习经历', skill: '专业技能' });
  });

  it('上一段没拆进字段的一行（bullet、句子）不当下一段的标题', () => {
    const loose = text.replace('- 我负责数据清洗和可视化部分', '- 我负责数据清洗和可视化部分\n- 每周和产品同学对一次口径').replace('\n专业技能', '');
    const p: Pick<Profile, 'resumes' | 'fields'> = { ...profile, resumes: { zh: { ...profile.resumes.zh!, text: loose } } };
    expect(sectionHeadings(p, 'zh').skill).toBeUndefined();
  });

  it('没有这种语言的简历：空', () => {
    expect(sectionHeadings(profile, 'en')).toEqual({});
  });
});
