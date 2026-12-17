// 经历标题行、段标题、技能圆点照原简历排（2026-12-17）。原文是虚构的，每句都是新写的
import { describe, expect, it } from 'vitest';
import { composeResume, entryRows, legacyView, profileForFill, startDraft, type Job, type Lang, type Profile } from '../../src/contracts';
import { f, layoutEn as en, profileOf } from '../fixtures/layout-en';
const entries = (p: Profile, lang: Lang) => composeResume(p, lang).sections.flatMap((s) => s.items).filter((x) => x.kind === 'entry');

describe('经历标题行照原简历摆', () => {
  it('职位在上、公司在下：职位放第一行，时间跟职位，地点跟公司', () => {
    const [job] = entries(en, 'en');
    expect(job).toMatchObject({ org: 'Kestrel Water Trust', role: 'Field Data Assistant', place: 'Tacoma, WA', layout: { first: 'role', split: true, date: 1, place: 2 } });
    expect(entryRows(job!, 'en')).toEqual({ first: 'role', second: 'org', split: true, right: [['date'], ['place']] });
  });
  it('学校和地点一行、学位和时间一行：地点放第一行，时间放第二行', () => {
    const [, school] = entries(en, 'en');
    expect(entryRows(school!, 'en')).toEqual({ first: 'org', second: 'role', split: true, right: [['place'], ['date']] });
  });
  it('中文：名称和时间一行、职位和地点一行', () => {
    const text = '实习经历\n青梧数据 2025.07 – 2025.09\n数据分析实习生 杭州\n- 每周整理门店销量';
    const zh = profileOf('zh', text, [f('zh', 'experience', 0, 'company', '青梧数据', '青梧数据 2025.07 – 2025.09'), f('zh', 'experience', 0, 'start', '2025.07', '青梧数据 2025.07 – 2025.09'),
      f('zh', 'experience', 0, 'title', '数据分析实习生', '数据分析实习生 杭州'), f('zh', 'experience', 0, 'location', '杭州', '数据分析实习生 杭州')]);
    expect(entryRows(entries(zh, 'zh')[0]!, 'zh')).toEqual({ first: 'org', second: 'role', split: true, right: [['date'], ['place']] });
  });
  it('没有原文、名称和职位在同一行：照平常排，地点跟时间在同一行', () => {
    const line = { org: '青梧数据', role: '实习生', date: '2025.07', place: '杭州' };
    expect(entryRows(line, 'zh')).toEqual({ first: 'org', second: 'role', split: false, right: [['date', 'place'], []] });
    expect(entryRows({ ...line, place: '' }, 'en')).toEqual({ first: 'org', second: 'role', split: true, right: [['date'], []] });
  });
  it('职位是从下面的要点里认出来的（不在名称下一行）：看不出怎么摆，照平常排', () => {
    const text = '项目经历\n溪桥问卷小工具 2025.03 – 2025.05\n- 我负责抽样和复核';
    const zh = profileOf('zh', text, [f('zh', 'project', 0, 'name', '溪桥问卷小工具', '溪桥问卷小工具 2025.03 – 2025.05'), f('zh', 'project', 0, 'role', '我负责抽样和复核', '- 我负责抽样和复核')]);
    expect(entries(zh, 'zh')[0]!.layout).toBeUndefined();
  });
});

describe('段标题照原简历的叫法', () => {
  it('用原文的标题；技能行首带「- 」的画成圆点', () => {
    const r = composeResume(en, 'en');
    expect(r.sections.map((s) => s.title)).toEqual(['Relevant Experience', 'Education', 'Technical Skills']);
    expect(r.sections.at(-1)!.items.map((x) => [x.kind, x.kind === 'entry' ? '' : x.text])).toEqual([['bullet', 'QGIS, R'], ['bullet', 'Field sampling']]);
  });
  it('技能不带圆点的照旧是普通一行', () => {
    const p = profileOf('zh', '专业技能\n编程：Python、SQL\n工具：Excel', [f('zh', 'skill', 0, 'skills', '编程：Python、SQL\n工具：Excel')]);
    expect(composeResume(p, 'zh').sections[0]!.items.map((x) => x.kind)).toEqual(['text', 'text']);
  });
  it('一段的条目在原文里分在两个标题下面（「实践经历」「科研经历」都认成项目）：用平常的叫法', () => {
    const text = '实践经历\n学生大使 2024.09\n科研经历\n湿地调查 2025.03';
    const p = profileOf('zh', text, [f('zh', 'project', 0, 'name', '学生大使', '学生大使 2024.09'), f('zh', 'project', 1, 'name', '湿地调查', '湿地调查 2025.03')]);
    expect(composeResume(p, 'zh').sections[0]!.title).toBe('项目经历');
  });
});

it('定稿上的地点拆回去填网申', () => {
  const doc = startDraft(en, 'en').doc;
  const job = { resumeFile: { id: 'f', name: 'a.pdf', type: 'application/pdf' }, finalResume: { doc, basis: 'x', fileId: 'f', savedAt: '' } } as unknown as Job;
  const pick = (p: Profile) => p.fields.filter((x) => x.key === 'location' && x.lang === 'en').map((x) => `${x.section}.${x.index}=${x.value}`).sort();
  expect(pick(profileForFill(en, 'en', job))).toEqual(['education.0=Olympia, WA', 'experience.0=Tacoma, WA']);
  expect(pick(legacyView(en, 'en'))).toEqual(pick(profileForFill(en, 'en', job)));
});
