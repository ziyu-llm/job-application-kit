// 简历照原简历的段和行（ADR 0012，任务单 20）。原文是虚构的，每句都是新写的
import { describe, expect, it } from 'vitest';
import { addPaperLine, basisChange, composedText, layoutResume, lineLead, unrecognizedLines, paperBasis, staleContact, profileForFill, removePaperLine, resumeOf, setPaperText, startDraft, type Job, type PaperDoc, type Profile } from '../../src/contracts';
import { f, layoutEn, profileOf } from '../fixtures/layout-en';
import { layoutZh as zh } from '../fixtures/layout-zh';

const view = (p: Profile) => layoutResume(p, 'zh')!.sections.map((s) => [s.title, ...s.items.map((x) => (x.kind === 'entry' ? `# ${x.org}|${x.role}|${x.date}` : `${x.kind === 'bullet' ? '- ' : ''}${x.text}`))]);

describe('简历照原简历的段和行', () => {
  it('段、段标题、每行的先后都照原文；技能和语言写在一起的还在一起；没识别进条目的行（爱好）也在', () => {
    expect(view(zh)).toEqual([
      ['教育背景', '# 临川理工大学|统计学 本科|2022.09 – 2026.06', 'GPA 3.7/4.0 | 主修课程：回归分析、数据库原理', '荣誉奖项：校级一等奖学金，数学建模省赛二等奖'],
      ['实践经历', '# 社区图书角志愿者||2023.03 – 2023.12', '- 每周整理借阅登记，按月汇总给社区'],
      ['科研经历', '# 湖岸鸟类计数小程序|Python、SQLite|2025.02 – 2025.06', '- 搭了记录表单，给 3 位同学一起用', '- 每晚自动汇总当天的计数'],
      ['专业技能', '编程：Python、SQL、R', '语言：英语（雅思 7.0），普通话（母语）', '爱好：长跑'],
    ]);
  });
  it('姓名、联系方式取原文第一个段标题前面的', () => {
    const r = layoutResume(zh, 'zh')!;
    expect([r.name, r.contact]).toEqual(['程雨桐', ['电话：139-0000-2468', '邮箱：yutong.c@example.com']]);
  });
  it('同一类可以有几段（实践、科研都是项目），每段有自己的 key', () => {
    const r = layoutResume(zh, 'zh')!;
    expect(r.sections.map((s) => s.section)).toEqual(['education', 'project', 'project', 'skill']);
    expect(new Set(r.sections.map((s) => s.key)).size).toBe(4);
  });
  it('标题行上剩下的字（技术栈）没对上任何一格：印在职位的位置，标明不是职位', () => {
    const head = layoutResume(zh, 'zh')!.sections[2]!.items[0]!;
    expect(head).toMatchObject({ kind: 'entry', role: 'Python、SQLite', free: true });
  });
  it('写成一行的获奖记着是获奖，填网申时能拆回一项一项', () => {
    const awards = layoutResume(zh, 'zh')!.sections[0]!.items[2]!;
    expect(awards).toMatchObject({ of: 'award', label: '荣誉奖项：', sep: '，', fieldIds: ['zh.award.0.award', 'zh.award.1.award'] });
  });
  it('每行记着来自哪几格', () => {
    const skills = layoutResume(zh, 'zh')!.sections[3]!.items;
    expect(skills.map((x) => x.fieldIds)).toEqual([['zh.skill.0.skills'], ['zh.language.0.name', 'zh.language.0.score', 'zh.language.1.name', 'zh.language.1.level'], []]);
  });
  it('发给模型的简历文字就是照原文排的这一份', () => {
    expect(composedText(resumeOf(zh, 'zh'))).toContain('专业技能\n编程：Python、SQL、R\n语言：英语（雅思 7.0），普通话（母语）');
  });
  it('原文里语言本来就单独一段：照旧单独一段', () => {
    const text = '林可\n专业技能\n编程：Python\n语言\n英语：雅思 7.0';
    const p = profileOf('zh', text, [f('zh', 'basic', 0, 'name', '林可'), f('zh', 'skill', 0, 'skills', '编程：Python'), f('zh', 'language', 0, 'name', '英语', '英语：雅思 7.0'), f('zh', 'language', 0, 'score', '雅思 7.0', '英语：雅思 7.0')]);
    expect(view(p)).toEqual([['专业技能', '编程：Python'], ['语言', '英语：雅思 7.0']]);
  });
  it('英文：经历标题行照原文摆，段标题照原文', () => {
    const r = layoutResume(layoutEn, 'en')!;
    expect(r.sections.map((s) => s.title)).toEqual(['Relevant Experience', 'Education', 'Technical Skills']);
    expect(r.sections[0]!.items[0]).toMatchObject({ kind: 'entry', org: 'Kestrel Water Trust', role: 'Field Data Assistant', layout: { first: 'role', split: true } });
    expect(r.sections[2]!.items.map((x) => [x.kind, x.kind === 'entry' ? '' : x.text])).toEqual([['bullet', 'QGIS, R'], ['bullet', 'Field sampling']]);
  });
  it('没导入原文、只有手动加的条目：照旧由条目拼', () => {
    const p: Profile = { resumes: {}, thoughts: [], deepNotes: [], fields: [{ ...f('zh', 'skill', 0, 'skills', '编程：Python'), quote: '', entry: 'm1' }] };
    expect(layoutResume(p, 'zh')).toBeNull();
    expect(resumeOf(p, 'zh').sections.map((s) => s.title)).toEqual(['专业技能']);
  });
  it('在「我的资料」里改了姓名：简历上还是原文的姓名，只印一次；不算简历有更新，重新导入了才算', () => {
    const p: Profile = { ...zh, fields: zh.fields.map((x) => (x.section === 'basic' && x.key === 'name' ? { ...x, value: '程雨同' } : x)) };
    const r = layoutResume(p, 'zh')!; expect([r.name, r.contact]).toEqual(['程雨桐', ['电话：139-0000-2468', '邮箱：yutong.c@example.com']]);
    expect(paperBasis(p, 'zh')).toBe(paperBasis(zh, 'zh'));
    expect(paperBasis({ ...zh, resumes: { zh: { ...zh.resumes.zh!, importedAt: '2026-12-18T00:00:00Z' } } }, 'zh')).not.toBe(paperBasis(zh, 'zh'));
  });
  it('在「我的资料」里手动加的一段经历不进简历', () => {
    const p = { ...zh, fields: [...zh.fields, { ...f('zh', 'experience', 0, 'company', '手动加的公司'), quote: '', entry: 'm2' }] };
    expect(JSON.stringify(layoutResume(p, 'zh'))).not.toContain('手动加的公司');
  });
});

describe('段标题不在常见叫法里也认得', () => {
  // 「工具与外语」不在常见叫法里：短、没进任何格、上面是项目下面是技能，就是段标题
  const text = ['林可', '电话：138-0000-1357', '项目经历', '湖岸鸟类计数小程序 2025.02 – 2025.06', '主要工作', '- 搭了记录表单，给 3 位同学一起用', '工具与外语', '数据分析与可视化工具：R、Tableau，做过课程/社团的周报', '外语：英语（四级 560）'].join('\n');
  const head = '湖岸鸟类计数小程序 2025.02 – 2025.06';
  const p = profileOf('zh', text, [f('zh', 'basic', 0, 'name', '林可'), f('zh', 'basic', 0, 'phone', '138-0000-1357', '电话：138-0000-1357'),
    f('zh', 'project', 0, 'name', '湖岸鸟类计数小程序', head), f('zh', 'project', 0, 'start', '2025.02', head), f('zh', 'project', 0, 'end', '2025.06', head),
    f('zh', 'project', 0, 'description', '- 搭了记录表单，给 3 位同学一起用'), f('zh', 'skill', 0, 'skills', '数据分析与可视化工具：R、Tableau，做过课程/社团的周报'),
    f('zh', 'language', 0, 'name', '英语', '外语：英语（四级 560）'), f('zh', 'language', 0, 'score', '四级 560', '外语：英语（四级 560）')]);
  it('照原文单独成一段，标题照原文', () => {
    expect(view(p)).toEqual([
      ['项目经历', '# 湖岸鸟类计数小程序||2025.02 – 2025.06', '主要工作', '- 搭了记录表单，给 3 位同学一起用'],
      ['工具与外语', '数据分析与可视化工具：R、Tableau，做过课程/社团的周报', '外语：英语（四级 560）'],
    ]);
    expect(layoutResume(p, 'zh')!.sections.map((s) => s.section)).toEqual(['project', 'skill']);
  });
  it('两栏简历读出来的零散短行（挨着的不是内容）不当标题，一行都不丢', () => {
    const scattered = text.replace('工具与外语', '工具与外语\nA\nHTML • CSS •');
    const q = { ...p, resumes: { zh: { ...p.resumes.zh!, text: scattered } } };
    // 「工具与外语」下面挨着的是零散的「A」，看不出是标题，照旧留在上一段；没有一行丢掉
    expect(view(q)).toEqual([['项目经历', '# 湖岸鸟类计数小程序||2025.02 – 2025.06', '主要工作', '- 搭了记录表单，给 3 位同学一起用', '工具与外语', 'A', 'HTML • CSS •', '数据分析与可视化工具：R、Tableau，做过课程/社团的周报', '外语：英语（四级 560）']]);
  });
  it('段标题不算没认出来的行；同一段里夹着的小标题（主要工作）照旧算', () => {
    expect(unrecognizedLines(text, p.fields)).toEqual(['主要工作']);
  });
});

it('照原文排的规则改过：以前生成的提示「旧排法」，重新生成只重排；同一版规则下换了原文才算重新导入', () => {
  const now = paperBasis(zh, 'zh');
  expect(basisChange('o:abc', now)).toBe('layout');
  expect(basisChange(`${now.split(':')[0]}:abc`, now)).toBe('imported');
  expect(basisChange('h123', now)).toBe('layout');
  expect(basisChange('h123', 'h456')).toBe('profile');
});

describe('行首小标题加粗：预览和导出用同一条规则', () => {
  it('句子里有「/」照样加粗', () => expect(lineLead('数据分析与可视化工具：R、Tableau，做过课程/社团的周报')).toBe('数据分析与可视化工具：'.length));
  it('整行是网址、邮箱的不加粗', () => {
    expect(lineLead('主页：https://example.com/a')).toBe('主页：'.length);
    expect(lineLead('https://example.com/a')).toBe(0);
    expect(lineLead('邮箱：lin.k@example.com')).toBe(0);
    expect(lineLead('框架：Node.js')).toBe('框架：'.length);
  });
});

describe('照原文排的定稿拆回去填网申', () => {
  const job = (doc: PaperDoc) => ({ resumeFile: { id: 'f', name: 'a.pdf', type: 'application/pdf' }, finalResume: { doc, basis: 'x', fileId: 'f', savedAt: '' } }) as unknown as Job;
  const fill = (doc: PaperDoc) => profileForFill(zh, 'zh', job(doc)).fields;
  const value = (doc: PaperDoc, section: string, index: number, key: string) => fill(doc).find((x) => x.section === section && x.index === index && x.key === key)?.value;
  const idOf = (doc: PaperDoc, part: string) => doc.sections.flatMap((x) => x.items).find((x) => (x.kind === 'entry' ? x.org : x.text).includes(part))!.id;
  const doc = startDraft(zh, 'zh').doc;
  it('没改过：每一格和资料一样；技能只填技能那一行，语言、爱好不混进去；技术栈不当成角色', () => {
    expect(value(doc, 'skill', 0, 'skills')).toBe('编程：Python、SQL、R');
    expect(value(doc, 'project', 1, 'name')).toBe('湖岸鸟类计数小程序');
    expect(value(doc, 'project', 1, 'role')).toBeUndefined();
    expect(value(doc, 'project', 1, 'description')).toBe('搭了记录表单，给 3 位同学一起用\n每晚自动汇总当天的计数');
    expect(value(doc, 'education', 0, 'gpa')).toBe('3.7/4.0'); expect(value(doc, 'education', 0, 'courses')).toBe('回归分析、数据库原理');
    expect(fill(doc).filter((x) => x.section === 'award').map((x) => x.value)).toEqual(['校级一等奖学金', '数学建模省赛二等奖']);
  });
  it('改过的句子、新加的要点、删掉的句子照定稿', () => {
    let next = setPaperText(doc, { id: idOf(doc, '每晚'), field: 'text' }, '每晚自动汇总当天的计数并发到群里');
    [next] = addPaperLine(next, idOf(next, '每晚'), '加了离线缓存');
    next = removePaperLine(next, idOf(next, '搭了记录表单'));
    expect(value(next, 'project', 1, 'description')).toBe('每晚自动汇总当天的计数并发到群里\n加了离线缓存');
  });
  it('一行都对不上资料的段（只写爱好）：纸上新加的行不填进技能', () => {
    const p: Profile = { ...zh, resumes: { zh: { ...zh.resumes.zh!, text: `${zh.resumes.zh!.text}\n兴趣爱好\n长跑、做饭` } } };
    const d = startDraft(p, 'zh').doc; const [next] = addPaperLine(d, d.sections.at(-1)!.items[0]!.id, '读书');
    expect(fill(next).filter((x) => x.section === 'skill').map((x) => x.value)).toEqual(['编程：Python、SQL、R']);
    expect(profileForFill(p, 'zh', job(next)).fields.some((x) => x.value.includes('读书'))).toBe(false);
  });
  it('选过「保持不变」：改了电话也不再提醒', () => {
    const now: Profile = { ...zh, fields: zh.fields.map((x) => (x.key === 'phone' ? { ...x, value: '139-0000-9999' } : x)) };
    expect(staleContact(now, job(doc))).toEqual(['phone']);
    expect(staleContact(now, { ...job(doc), resumeKept: { zh: paperBasis(now, 'zh') } })).toEqual([]);
  });
  describe('项目链接写在项目名那一行的括号里', () => {
    const head = '社区图书角志愿者（GitHub: https://github.com/example/book-corner） 2023.03 – 2023.12';
    const p: Profile = { ...zh, resumes: { zh: { ...zh.resumes.zh!, text: zh.resumes.zh!.text.replace('社区图书角志愿者 2023.03 – 2023.12', head) } },
      fields: [...zh.fields.map((x) => (x.quote === '社区图书角志愿者 2023.03 – 2023.12' ? { ...x, quote: head } : x)), f('shared', 'project', 0, 'link', 'https://github.com/example/book-corner', head)] };
    const d = startDraft(p, 'zh').doc; const at = (doc: PaperDoc) => doc.sections.flatMap((x) => x.items).find((x) => x.kind === 'entry' && x.org === '社区图书角志愿者')!;
    const link = (doc: PaperDoc) => profileForFill(p, 'zh', job(doc)).fields.find((x) => x.section === 'project' && x.index === 0 && x.key === 'link')?.value;
    it('照原文留在同一行，不另起一行', () => {
      expect(at(d)).toMatchObject({ kind: 'entry', role: '（GitHub: https://github.com/example/book-corner）', date: '2023.03 – 2023.12' });
      expect(composedText(resumeOf(p, 'zh'))).not.toMatch(/\nhttps:\/\/github\.com\/example\/book-corner/);
    });
    it('填网申时链接照纸上的填，不当成角色', () => {
      expect(link(d)).toBe('https://github.com/example/book-corner');
      expect(profileForFill(p, 'zh', job(d)).fields.find((x) => x.section === 'project' && x.index === 0 && x.key === 'role')).toBeUndefined();
      const next = setPaperText(d, { id: at(d).id, field: 'role' }, '（GitHub: https://github.com/example/book-corner-v2）');
      expect(link(next)).toBe('https://github.com/example/book-corner-v2');
    });
  });
  it('在技能段里新加一句：算技能', () => {
    const [next] = addPaperLine(doc, idOf(doc, '编程'), '工具：Excel');
    expect(value(next, 'skill', 0, 'skills')).toBe('编程：Python、SQL、R\n工具：Excel');
  });
});

it('纸上每行的编号不带「.」：改简历页用「行号.字段」认光标在哪一格', () => {
  const ids = startDraft(zh, 'zh').doc.sections.flatMap((s) => s.items.map((x) => x.id));
  expect(ids.length).toBeGreaterThan(5); expect(ids.filter((id) => id.includes('.'))).toEqual([]); expect(new Set(ids).size).toBe(ids.length);
});
