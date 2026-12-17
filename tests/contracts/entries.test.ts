// 「我的资料」以条目为准（v0.3 任务单 15）：旧数据读成条目、条目拼成简历、没认出来的行、两个页面同时改。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  FORM_INFO_KEYS, addEntry, citationSources, composeResume, composedText, entriesIn, hasResume, interviewProjects, legacyView, linkKind, makeBackup,
  mapChangesToFields, normalizeProfile, parseBackup, planAutofill, profileToSources, resumeText, setLegacyValue, tailoringBase, unrecognizedLines, visibleChanges,
  type Job, type Lang, type Profile, type ProfileField, type ScannedField,
} from '../../src/contracts';
import { createEngine } from '../../src/engine';
import type { ModelRequest } from '../../src/engine/model';
import { foundCitations } from '../../src/honesty';
import { replaceFields, replaceResume } from '../../src/entrypoints/manager/model';
import { readManagerData, restoreManagerBackup } from '../../src/entrypoints/manager/useManagerJobs';
import { readJobs, readProfile, saveProfile, writeProfile } from '../../src/storage';
import { jdSource, loadJds } from '../fixtures/load';
import { algo } from '../fixtures/personas/algo';
import { data } from '../fixtures/personas/data';
import { eng } from '../fixtures/personas/eng';
import { pivot } from '../fixtures/personas/pivot';

beforeEach(() => fakeBrowser.reset());
const value = (profile: Profile, id: string) => profile.fields.find((f) => f.id === id)?.value;
const old = (name: string) => {
  const text = readFileSync(resolve(__dirname, `../fixtures/backups/${name}.backup.json`), 'utf8');
  return { text, raw: JSON.parse(text).data as { profile: Profile; packs: Job[] } };
};

describe.each(['v0.1', 'v0.2', 'v0.3-before-entries'])('%s 的旧数据', (name) => {
  const { text, raw } = old(name);
  const load = async () => {
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await restoreManagerBackup(parsed.data);
    return { profile: await readProfile(), jobs: await readJobs() };
  };

  it('读出来逐项对得上：每个字段、每项网申常用资料、开放题、深度履历、简历、岗位', async () => {
    const { profile, jobs } = await load();
    const view = legacyView(profile);
    for (const f of raw.profile.fields) {
      const same = view.fields.find((x) => x.id === f.id);
      expect(same?.value, f.id).toBe(f.value); expect(same?.quote).toBe(f.quote);
    }
    for (const key of FORM_INFO_KEYS) expect(view.formInfo?.[key], key).toBe(raw.profile.formInfo?.[key]);
    expect(profile.thoughts).toEqual(raw.profile.thoughts);
    expect(profile.deepNotes).toEqual(raw.profile.deepNotes);
    expect(profile.resumes).toEqual(raw.profile.resumes);
    expect(jobs).toEqual(raw.packs);
  });

  it('同一项不出现两份；读两次一样', async () => {
    const { profile } = await load();
    expect(profile.fields.some((f) => f.section === 'basic' && (f.key === 'github' || f.key === 'website'))).toBe(false);
    for (const key of ['linkedin', 'language', 'languageLevel', 'languageScores'] as const) expect(profile.formInfo?.[key]).toBeUndefined();
    expect(new Set(profile.fields.map((f) => f.id)).size).toBe(profile.fields.length);
    expect(normalizeProfile(profile)).toEqual(profile);
  });

  it('只读不改存着的', async () => {
    await load();
    expect((await fakeBrowser.storage.local.get('profile')).profile).toEqual(raw.profile);
  });

  it('导出再导入一样', async () => {
    const before = await load();
    const again = parseBackup(JSON.stringify(makeBackup(await readManagerData())));
    if (!again.ok) throw new Error(again.error);
    fakeBrowser.reset(); await restoreManagerBackup(again.data);
    expect(await readProfile()).toEqual(before.profile); expect(await readJobs()).toEqual(before.jobs);
  });

  it('旧的改动清单照样能打开，出处还能显示', async () => {
    const { profile, jobs } = await load(); const sources = citationSources(profile);
    for (const job of jobs.filter((one) => one.tailoring)) {
      const t = job.tailoring!; const base = tailoringBase(profile, t.lang, t); const rawText = raw.profile.resumes[t.lang]?.text ?? '';
      expect(visibleChanges(t, base.text)).toEqual(visibleChanges(t, rawText));
      for (const { after } of t.changes) for (const c of after?.citations ?? []) {
        if (c.sourceId === `resume:${t.lang}` && rawText.includes(c.quote)) expect(foundCitations([c], sources)).toHaveLength(1);
      }
    }
  });
});

it('坏的备份整份拒绝', () => {
  const { text } = old('v0.2');
  const broken = (change: (profile: any) => void) => { const file = JSON.parse(text); change(file.data.profile); return parseBackup(JSON.stringify(file)).ok; };
  expect(broken((p) => { p.resumes.zh.unrecognized = [1]; })).toBe(false);
  expect(broken((p) => { p.fields[0].entry = 1; })).toBe(false);
  expect(broken(() => {})).toBe(true);
});

describe('链接和语言', () => {
  const base: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };
  it.each([
    ['', 'github.com/a', 'github'], ['', 'https://a.github.io', 'website'], ['', 'linkedin.com/in/a', 'linkedin'], ['', 'https://ruolan.example.com', 'website'],
    ['', 'https://www.kaggle.com/a', 'other'], ['个人网站', 'https://zhihu.com/people/a', 'website'], ['论文', 'https://a.example.com', 'other'],
  ] as const)('%s %s → %s', (name, url, kind) => expect(linkKind(name, url)).toBe(kind));

  it('GitHub 只写了用户名、个人网站放在别的平台上：补上名称，填表时还认得出', () => {
    const f = (key: string, v: string): ProfileField => ({ id: `shared.basic.0.${key}`, section: 'basic', index: 0, key, value: v, lang: 'shared', quote: v });
    const view = legacyView({ ...base, fields: [f('github', 'ruolan-x'), f('website', 'zhihu.com/people/ruolan')], formInfo: { linkedin: 'in/ruolan' } });
    expect([value(view, 'shared.basic.0.github'), value(view, 'shared.basic.0.website'), view.formInfo?.linkedin]).toEqual(['ruolan-x', 'zhihu.com/people/ruolan', 'in/ruolan']);
  });
  it('一个字一个字打进去、清空、重打，始终是同一条', () => {
    let p = base;
    for (const text of ['h', 'https://link', 'https://linkedin.com/in/a', '', 'linkedin.com/in/b']) { p = setLegacyValue(p, 'form.linkedin', text); expect(legacyView(p).formInfo?.linkedin).toBe(text); }
    expect(entriesIn(p.fields, 'link')).toHaveLength(1);
    for (const text of ['雅', '雅思 7.5', '', 'CET-6 602']) { p = setLegacyValue(p, 'form.languageScores', text); expect(legacyView(p).formInfo?.languageScores).toBe(text); }
    p = setLegacyValue(p, 'form.language', '英语');
    expect(entriesIn(p.fields, 'language')).toHaveLength(1);
  });
  it('普通话不是外语；英文表优先用英文资料里的', () => {
    let p = addEntry(base, 'language', 'zh', { name: '普通话', level: '母语' }); p = addEntry(p, 'language', 'zh', { name: '日语', score: 'N1' });
    expect(legacyView(p, 'zh').formInfo).toMatchObject({ language: '日语', languageScores: 'N1' });
    p = addEntry(p, 'language', 'en', { name: 'Japanese', score: 'JLPT N1' });
    expect(legacyView(p, 'en').formInfo).toMatchObject({ language: 'Japanese', languageScores: 'JLPT N1' });
  });
});

describe('条目拼成的简历', () => {
  it.each(['zh', 'en'] as const)('%s：每个字段都在里面，共用的也在', (lang) => {
    const text = resumeText(pivot, lang);
    for (const f of normalizeProfile(pivot).fields) {
      if ((f.lang !== lang && f.lang !== 'shared') || (f.section === 'link' && f.key === 'name')) continue;
      for (const line of f.value.split('\n')) expect(text, f.id).toContain(line.trim().replace(/^https?:\/\//, ''));
    }
    expect(text).not.toContain(lang === 'zh' ? 'Chengxi University' : '澄溪大学');
  });
  it('中文版式', () => {
    const text = resumeText(pivot, 'zh');
    expect(text.split('\n').slice(0, 8)).toEqual(['许若澜', '电话：136-0000-8192 | 邮箱：ruolan.xu@example.com | 苏州 | linkedin.example.com/in/ruolan-xu', '', '教育背景',
      '澄溪大学 数据科学 硕士 2025.09 – 2027.06', 'GPA 3.85/4.0 | 主修课程：统计学习、实验设计与因果推断、自然语言处理导论', '南汀财经大学 经济统计学 本科 2021.09 – 2025.06', '']);
    expect(text.endsWith('语言\n英语：熟练（C1），雅思 7.5，CET-6 602')).toBe(true);
  });
  it('证书、个人简介、补充说明、链接都印得出来；空的不留分段', () => {
    let p: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };
    p = addEntry(p, 'intro', 'en', { summary: 'Data person.' });
    p = addEntry(p, 'education', 'en', { school: 'Beiling University', degree: 'M.S.', major: 'Statistics', note: 'Dean list\nTA for two terms' });
    p = addEntry(p, 'award', 'en', { award: 'AWS Certified', issuer: 'Amazon', date: '2026' });
    p = addEntry(p, 'link', 'en', { name: 'Blog', url: 'https://blog.example.com' });
    expect(composedText(composeResume(p, 'en'))).toBe('blog.example.com\n\nSUMMARY\nData person.\n\nEDUCATION\nBeiling University M.S. in Statistics\nDean list\nTA for two terms\n\nCERTIFICATIONS & AWARDS\nAWS Certified, Amazon, 2026');
    expect(composeResume(p, 'zh').sections).toEqual([]);
  });
  it('新的改动清单对照条目：改动落在对的字段上，同一句也能按经历分开', () => {
    const text = resumeText(pivot, 'zh');
    const before = '- 用 Superset 搭建项目周报看板，供项目组 6 位同事每周查看交付进度';
    expect(text).toContain(before);
    const base = tailoringBase(pivot, 'zh', { basis: 'entries' });
    const map = mapChangesToFields(base.profile, 'zh', [{ id: 'a', before }, { id: 'b', before: '2025.06' }, { id: 'c', before: '沐川咨询 研究助理（暑期） 2024.07 – 2024.09' }]);
    expect(map.spots.a).toMatchObject({ fieldId: 'zh.experience.0.description' }); expect(map.spots.b).toMatchObject({ fieldId: 'zh.education.1.end' });
    expect(map.lines[0]).toMatchObject({ place: { kind: 'after', section: 'experience', index: 1 } }); expect(map.unplaced).toEqual([]);
  });
});

// ---------- 手动加的一段真的算数 ----------

describe('手动加一段简历里没有的实习', () => {
  const COMPANY = '雾岭数据'; const LINE = '- 给客服质检搭了一套抽样脚本，每周抽 60 通录音';
  const profile = addEntry(pivot, 'experience', 'zh', { company: COMPANY, title: '数据实习生', start: '2025.12', end: '2026.02', description: LINE });
  const jd = jdSource(loadJds().find((item) => item.lang === 'zh')!);
  /** 模型不真调：记下发出去的内容，回一句不能用的 */
  async function sent(call: (engine: ReturnType<typeof createEngine>) => Promise<unknown>): Promise<string> {
    const model = vi.fn(async (_request: ModelRequest) => ({ stop_reason: 'end_turn' as const, content: [{ type: 'text' as const, text: '{}' }] }));
    await call(createEngine({ apiKey: '' }, { model })).catch(() => {});
    expect(model).toHaveBeenCalled();
    return model.mock.calls[0]![0].prompt;
  }
  it.each([
    ['匹配度', (e: ReturnType<typeof createEngine>) => e.buildMatch({ jd, profile })],
    ['改简历', (e: ReturnType<typeof createEngine>) => e.buildTailoring({ jd, profile, lang: 'zh' })],
    ['开放题', (e: ReturnType<typeof createEngine>) => e.buildOpenAnswer({ jd, profile, lang: 'zh', question: '自我介绍', limit: null })],
    ['面试准备', (e: ReturnType<typeof createEngine>) => e.buildInterviewPack({ jd, notes: [], gaps: [], profile, lang: 'zh' })],
    ['新岗位打分', (e: ReturnType<typeof createEngine>) => e.scoreRadarBatch({ jobs: [{ id: 'x', text: jd.text } as never], profile })],
  ])('%s发给模型的简历里有它', async (_name, call) => {
    const { sources } = JSON.parse(await sent(call)) as { sources: { id: string; text: string }[] };
    const resume = sources.find((s) => s.id === 'resume:zh')!.text;
    expect(resume).toContain(`${COMPANY} 数据实习生 2025.12 – 2026.02`); expect(resume).toContain(LINE);
  });
  it('面试追问的项目列表、出处里有它', () => {
    expect(interviewProjects(profile, 'zh').map((p) => p.title)).toContain(`${COMPANY} 数据实习生`);
    expect(foundCitations([{ sourceId: 'resume:zh', quote: LINE }], new Map(profileToSources(profile).map((s) => [s.id, s])))).toHaveLength(1);
  });
  it('自动填写填得出它', () => {
    const box = (label: string, token: string): ScannedField => ({ fieldToken: token, label, placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, value: '', section: 'experience', block: Number(token.slice(1)) });
    const plan = planAutofill({ fields: ['f0', 'f1', 'f2'].map((t) => box('公司名称', t)), adders: [] }, { profile, lang: 'zh' });
    expect(plan.fills.map((f) => f.value)).toContain(COMPANY);
  });
  it('没导入过简历、只手动填了，也能用', () => {
    const only = addEntry({ resumes: {}, fields: [], thoughts: [], deepNotes: [] }, 'experience', 'zh', { company: COMPANY });
    expect([hasResume(only, 'zh'), hasResume(only, 'en')]).toEqual([true, false]);
    expect(resumeText(only, 'zh')).toContain(COMPANY);
  });
  it('重新识别、换另一种语言的简历，都不冲掉', () => {
    const resume = pivot.resumes.zh!;
    const found = pivot.fields.filter((f) => f.lang === 'zh' || f.lang === 'shared');
    const next = replaceFields(replaceResume(profile, resume), resume, found);
    expect(entriesIn(next.fields, 'experience', 'zh').map((e) => e.fields.find((f) => f.key === 'company')!.value)).toEqual(['Thornbury Insights（上海办公室）', '沐川咨询', COMPANY]);
    expect(legacyView(next).formInfo).toMatchObject({ linkedin: pivot.formInfo!.linkedin, languageScores: pivot.formInfo!.languageScores });
    expect(new Set(next.fields.map((f) => f.id)).size).toBe(next.fields.length);
    expect(resumeText(replaceResume(profile, pivot.resumes.en!), 'zh')).toContain(COMPANY);
  });
  it('简历里识别出了同一种语言、同一个链接：不出现两份，留手动填的', () => {
    const resume = { ...pivot.resumes.zh!, text: `${pivot.resumes.zh!.text}\n英语 CET-6 602\n${pivot.formInfo!.linkedin}` };
    const f = (section: 'language' | 'link', key: string, v: string): ProfileField => ({ id: `${section === 'link' ? 'shared' : 'zh'}.${section}.0.${key}`, section, index: 0, key, value: v, lang: section === 'link' ? 'shared' : 'zh', quote: v });
    const next = replaceFields(pivot, resume, [f('language', 'name', '英语'), f('language', 'score', 'CET-6 602'), f('link', 'url', pivot.formInfo!.linkedin!)]);
    expect(entriesIn(next.fields, 'language')).toHaveLength(1); expect(entriesIn(next.fields, 'link')).toHaveLength(1);
    expect(legacyView(next).formInfo?.languageScores).toBe('雅思 7.5，CET-6 602');
  });
});

// ---------- 没认出来的行 ----------

describe('没进条目的行一行不漏', () => {
  const read = (p: Profile, lang: Lang) => p.fields.filter((f) => f.lang === lang || f.lang === 'shared');
  it('全认出来的没有；漏了一段、漏了一句，都列出来，顺序和原文一样', () => {
    const { text } = pivot.resumes.zh!; const fields = read(pivot, 'zh');
    expect(unrecognizedLines(text, fields)).toEqual(['政务问答机器人回答质量评测（硕士毕业设计，4 人小组） 2026.09 – 至今']); // 角色那格取的是别的句子，括号里的确实没进条目
    const missing = fields.filter((f) => !(f.section === 'experience' && f.index === 1) && f.section !== 'award');
    expect(unrecognizedLines(text, missing)).toEqual(['沐川咨询 研究助理（暑期） 2024.07 – 2024.09', '- 用 Stata 清洗和合并 3 轮入户调查数据，整理出约 4800 户的面板数据',
      '政务问答机器人回答质量评测（硕士毕业设计，4 人小组） 2026.09 – 至今', '2026 年澄溪大学数据科学学院优秀助教']);
  });
  it.each([['algo', algo], ['data', data], ['eng', eng], ['pivot', pivot]] as const)('%s 中英文：原文每一行要么有字段，要么列出来，要么是分段标题', (_name, p) => {
    for (const lang of ['zh', 'en'] as const) {
      const { text } = p.resumes[lang]!; const fields = read(p, lang); const listed = unrecognizedLines(text, fields);
      const flat = (s: string) => s.replace(/\s+/g, '');
      const rest = text.split('\n').map((line) => line.trim()).filter((line) => line && !listed.includes(line) && !fields.some((f) => flat(line).includes(flat(f.value)) || flat(f.value).includes(flat(line))));
      expect(rest.filter((line) => line.length > 25)).toEqual([]);
      for (const line of rest) expect(line).toMatch(/^[\p{L} &]+$/u);
      expect(text.split('\n').map((line) => line.trim()).filter((line) => listed.includes(line))).toEqual(listed);
      // 一个字段都没有：除了标题，全列出来
      expect(unrecognizedLines(text, []).length).toBeGreaterThanOrEqual(text.split('\n').filter((line) => line.trim().length > 25).length);
    }
  });
  it('「编程语言：」这种叫法不算漏，冒号后面没认出来的算', () => {
    expect(unrecognizedLines('专业技能\n编程语言：Python、SQL\n数据库：MySQL', [{ value: 'Python、SQL', quote: '编程语言：Python、SQL' }])).toEqual(['数据库：MySQL']);
  });
  it('识别完记在简历上，读得回来、进备份', async () => {
    const resume = pivot.resumes.zh!;
    const next = replaceFields(pivot, resume, pivot.fields.filter((f) => f.lang !== 'en' && f.section !== 'award'));
    expect(next.resumes.zh!.unrecognized).toContain('2026 年澄溪大学数据科学学院优秀助教');
    await writeProfile(next);
    const parsed = parseBackup(JSON.stringify(makeBackup(await readManagerData())));
    expect(parsed.ok && parsed.data.profile.resumes.zh!.unrecognized).toEqual(next.resumes.zh!.unrecognized);
  });
});

describe('两个主页面同时改', () => {
  const companies = (p: Profile) => entriesIn(p.fields, 'experience', 'zh').map((e) => e.fields.find((f) => f.key === 'company')?.value);
  it('改的是不同条目，都留得住', async () => {
    await writeProfile(pivot); const start = await readProfile();
    const edit = (id: string, v: string): Profile => ({ ...start, fields: start.fields.map((f) => (f.id === id ? { ...f, value: v, userEdited: true } : f)) });
    await Promise.all([saveProfile(() => start, edit('zh.experience.0.title', '甲')), saveProfile(() => start, edit('zh.project.1.name', '乙'))]);
    const now = await readProfile();
    expect([value(now, 'zh.experience.0.title'), value(now, 'zh.project.1.name')]).toEqual(['甲', '乙']);
  });
  it('各加一段实习：是两段，不混成一段；接着改、再存也对', async () => {
    await writeProfile(pivot); const start = await readProfile();
    const a = addEntry(start, 'experience', 'zh', { company: '甲公司', title: '甲职位' }); const b = addEntry(start, 'experience', 'zh', { company: '乙公司' });
    await saveProfile(() => start, a); const saved = await saveProfile(() => start, b);
    expect(companies(saved).slice(2).sort()).toEqual(['乙公司', '甲公司']);
    expect(entriesIn(saved.fields, 'experience', 'zh')).toHaveLength(4);
    const one = a.fields.find((f) => f.value === '甲职位')!;
    const more = { ...a, fields: [...a.fields.map((f) => (f === one ? { ...f, value: '新职位' } : f)), { ...one, id: one.id.replace(/title$/, 'start'), key: 'start', value: '2026.01' }] };
    const last = await saveProfile(() => a, more);
    const mine = entriesIn(last.fields, 'experience', 'zh').find((e) => e.fields.some((f) => f.value === '甲公司'))!;
    expect(mine.fields.map((f) => f.value).sort()).toEqual(['2026.01', '新职位', '甲公司']); expect(entriesIn(last.fields, 'experience', 'zh')).toHaveLength(4);
  });
});

// ---------- 审查时发现的（2026-12-16） ----------

describe('不丢、不串', () => {
  const none: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };
  const doc = (lang: Lang, text: string) => ({ lang, text, origin: 'paste' as const, warnings: [], importedAt: lang });
  const read = (lang: ProfileField['lang'], section: ProfileField['section'], index: number, key: string, v: string): ProfileField => ({ id: `${lang}.${section}.${index}.${key}`, section, index, key, value: v, lang, quote: v });
  const english = [read('zh', 'language', 0, 'name', '英语'), read('zh', 'language', 0, 'level', '熟练')];

  it('改过的 GitHub，导入另一份还写着旧链接的简历：用改过的，旧的不回来', () => {
    let p: Profile = { ...none, resumes: { zh: doc('zh', '张 github.com/old') }, fields: [read('zh', 'basic', 0, 'name', '张'), read('shared', 'link', 0, 'url', 'github.com/old')] };
    p = setLegacyValue(p, 'basic.github', 'github.com/new');
    const resume = doc('en', 'Zhang github.com/old'); const keep = p.fields.filter((f) => f.lang === 'shared' && f.userEdited);
    const next = replaceFields(replaceResume(p, resume), resume, [read('en', 'basic', 0, 'name', 'Zhang'), read('shared', 'link', 0, 'url', 'github.com/old')], keep);
    expect(entriesIn(next.fields, 'link').map((e) => e.fields.map((f) => f.value))).toEqual([['github.com/new']]);
  });
  it('手填的领英和简历里的不同：用手填的；别的网站都留着，填表先用手填的', () => {
    let p = setLegacyValue(none, 'form.linkedin', 'linkedin.com/in/new'); p = setLegacyValue(p, 'basic.website', 'https://mine.example.com');
    const resume = doc('zh', 'linkedin.com/in/old blog.example.com github.com/me/repo');
    const next = replaceFields(replaceResume(p, resume), resume, ['linkedin.com/in/old', 'blog.example.com', 'github.com/me/repo'].map((url, i) => read('shared', 'link', i, 'url', url)));
    expect(entriesIn(next.fields, 'link').map((e) => e.fields.find((f) => f.key === 'url')!.value).sort()).toEqual(['blog.example.com', 'github.com/me/repo', 'https://mine.example.com', 'linkedin.com/in/new']);
    expect([legacyView(next).formInfo?.linkedin, value(legacyView(next), 'shared.basic.0.website')]).toEqual(['linkedin.com/in/new', 'https://mine.example.com']);
  });
  it('两个页面各加第一个链接：两个都在', async () => {
    await writeProfile(none); const start = await readProfile();
    await saveProfile(() => start, setLegacyValue(start, 'basic.github', 'ruolan-x'));
    const view = legacyView(await saveProfile(() => start, setLegacyValue(start, 'basic.website', 'https://me.example.com')));
    expect([value(view, 'shared.basic.0.github'), value(view, 'shared.basic.0.website')]).toEqual(['ruolan-x', 'https://me.example.com']);
  });
  it('给识别出来的外语补了成绩：重新识别、删除简历都留着', async () => {
    const p = setLegacyValue({ ...none, resumes: { zh: doc('zh', '英语 熟练') }, fields: english }, 'form.languageScores', 'CET-6 602');
    const all = { language: '英语', languageLevel: '熟练', languageScores: 'CET-6 602' };
    const { deleteResume } = await import('../../src/entrypoints/manager/model');
    expect(legacyView(replaceFields(p, p.resumes.zh!, english)).formInfo).toEqual(all); expect(legacyView(deleteResume(p, 'zh')).formInfo).toEqual(all);
  });
  it('只填过成绩，再导入写了英语的简历：合成一门', () => {
    const p = normalizeProfile({ ...none, formInfo: { languageScores: 'CET-6 602' } }); const resume = doc('zh', '英语 熟练 日语 基础');
    const next = replaceFields(replaceResume(p, resume), resume, [...english, read('zh', 'language', 1, 'name', '日语')]);
    expect(legacyView(next).formInfo).toEqual({ language: '英语', languageLevel: '熟练', languageScores: 'CET-6 602' });
    expect(entriesIn(next.fields, 'language')).toHaveLength(2); expect(new Set(next.fields.map((f) => f.id)).size).toBe(next.fields.length);
  });
  it('补过的项目链接不会单独变成一条', () => {
    const found = [read('zh', 'project', 0, 'name', '甲项目'), read('zh', 'project', 1, 'name', '乙项目')];
    const p: Profile = { ...none, resumes: { zh: doc('zh', '甲项目\n乙项目') }, fields: [...found, { ...read('shared', 'project', 0, 'link', 'https://p.example.com'), quote: '', userEdited: true }] };
    expect(entriesIn(replaceFields(p, p.resumes.zh!, found).fields, 'project')).toHaveLength(2);
  });
  it('中文项目的链接不会印到英文项目下面；再导入英文简历也不会', () => {
    const name = read('en', 'project', 0, 'name', 'English Project');
    let p = addEntry({ ...none, fields: [name] }, 'project', 'zh', { name: '中文项目', link: 'https://zh.example.com' });
    expect(resumeText(p, 'en')).not.toContain('zh.example.com'); expect(resumeText(p, 'zh')).toContain('zh.example.com');
    const resume = doc('en', 'English Project\nSecond\nThird');
    p = replaceFields(replaceResume(p, resume), resume, [name, read('en', 'project', 1, 'name', 'Second'), read('en', 'project', 2, 'name', 'Third')]);
    expect(resumeText(p, 'en')).not.toContain('zh.example.com'); expect(resumeText(p, 'zh')).toContain('zh.example.com');
  });
  it('同一家公司的两份工作，手动那份没写时间：识别出来的不丢', () => {
    const p = addEntry({ ...none, resumes: { zh: doc('zh', '甲 分析师 2024.01') } }, 'experience', 'zh', { company: '甲', title: '经理' });
    const next = replaceFields(p, p.resumes.zh!, [read('zh', 'experience', 0, 'company', '甲'), read('zh', 'experience', 0, 'title', '分析师'), read('zh', 'experience', 0, 'start', '2024.01')]);
    expect(entriesIn(next.fields, 'experience')).toHaveLength(2);
  });
  it('识别失败、又手动加了一条：导入的文字照样发给模型', () => {
    const p = addEntry({ ...none, resumes: { zh: doc('zh', '完整的简历原文') } }, 'experience', 'zh', { company: '甲公司' });
    expect(resumeText(p, 'zh')).toContain('完整的简历原文'); expect(resumeText(p, 'zh')).toContain('甲公司');
  });
});
