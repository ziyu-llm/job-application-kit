// 用「我的资料」的条目拼成一份简历（v0.3 任务单 15，ADR 0010）。发给模型的、改简历页上的、以后排 PDF 的都用这一份，别处不另写拼法。
import type { Lang } from './common';
import { entriesIn, hasEntries, inOrder, notRecognized, legacyView, normalizeProfile, type Entry } from './entries';
import type { TailoringResult } from './job';
import { fieldId, FORM_INFO_KEYS, formInfoFieldId, type FieldSection, type Profile, type ProfileField } from './profile';
import { sourceId, type Source } from './source';
import { descriptionLines, foldText, valueSpans } from './tailor-map';

// ---------- 拼简历 ----------

/** 简历上的一行。entry 是经历的标题行；bullet 带圆点；text 是普通一行。fieldIds 说明这一行用了哪几个字段 */
export type ResumeLine = { fieldIds: string[]; /** 几格拼成一行时，拼的时候各格是什么。照定稿填网申时靠它拆回去 */ parts?: Record<string, string> } & (
  | { kind: 'entry'; org: string; role: string; date: string; /** 原文里名称和职位（专业）之间的分隔符，例如「|」；没有就照平常排 */ sep?: string; /** 职位那格是专业、学位两格拼的：拼的时候中间放的什么 */ join?: string;
    /** 地点（location 那格），没有就不印 */ place?: string; /** 照原文怎么摆，见 entryRows；没有就照平常排 */ layout?: EntryLayout }
  | { kind: 'bullet' | 'text'; text: string; /** 行首带着用户自己打的「- 」等符号时，原样的那一行 */ raw?: string;
    /** 获奖照原文写成一行、放在别的段里（例如教育背景下面「荣誉奖项：A，B」）：of 是 award，label 是行首的叫法，sep 是各项之间的分隔 */ of?: 'award'; label?: string; sep?: string }
);
/** 经历标题行照原文怎么摆（2026-12-17）：职位在前、职位另起一行、时间和地点各在第几行、同一行时地点在时间前面 */
export interface EntryLayout { first?: 'role'; split?: boolean; date?: 1 | 2; place?: 1 | 2; placeFirst?: boolean }
type EntryHead = { org: string; role: string; date: string; place?: string; sep?: string; layout?: EntryLayout };
/**
 * 经历标题行摆成一两行：左边第一行是 first（加粗），第二格和它同一行（split 为 false）或在第二行；右边每行放时间、地点。
 * PDF 和改简历页的纸面都照这个摆。原文没告诉怎么摆的：中文一行，英文有分隔符一行、没有就职位另起一行；时间在第一行，地点跟着第二格。
 */
export function entryRows(line: EntryHead, lang: Lang): { first: 'org' | 'role'; second: 'org' | 'role'; split: boolean; right: [('date' | 'place')[], ('date' | 'place')[]] } {
  const l = line.layout ?? {}; const first = l.first === 'role' ? 'role' : 'org'; const second = first === 'org' ? 'role' : 'org';
  const split = l.split ?? (lang === 'en' && !line.sep);
  const right: [('date' | 'place')[], ('date' | 'place')[]] = [[], []];
  for (const key of l.placeFirst ? (['place', 'date'] as const) : (['date', 'place'] as const)) {
    if (key === 'place' && !line.place?.trim()) continue;
    right[split ? (key === 'date' ? l.date ?? 1 : l.place ?? 2) - 1 : 0]!.push(key);
  }
  return { first, second, split, right };
}
export interface ResumeSection { section: FieldSection; title: string; items: ResumeLine[] }
export interface ComposedResume {
  lang: Lang;
  name: string;
  contact: string[];
  sections: ResumeSection[];
}

const TITLES: Record<Exclude<FieldSection, 'basic' | 'link'>, Record<Lang, string>> = {
  intro: { zh: '个人简介', en: 'SUMMARY' },
  education: { zh: '教育背景', en: 'EDUCATION' },
  experience: { zh: '实习经历', en: 'EXPERIENCE' },
  project: { zh: '项目经历', en: 'PROJECTS' },
  skill: { zh: '专业技能', en: 'SKILLS' },
  award: { zh: '证书和获奖', en: 'CERTIFICATIONS & AWARDS' },
  language: { zh: '语言', en: 'LANGUAGES' },
};

/** 简历上各段平常的先后。导入过原文的，按原文的先后排（sectionOrder） */
export const SECTION_ORDER: readonly FieldSection[] = Object.keys(TITLES) as FieldSection[];
type Titled = keyof typeof TITLES;

/**
 * 这种语言的简历上各段的先后：按每段识别时的原句在导入原文里最早出现的位置排（2026-12-16 产品负责人定，
 * 例如获奖写在教育背景下面，就紧跟在教育背景后面）。原文里找不到的段（手动加的、没导入原文的），放在平常排在它前面的那段后面。
 */
export function sectionOrder(profile: Profile, lang: Lang): Titled[] {
  const { fields } = normalizeProfile(profile);
  const squash = (t: string) => t.replace(/\s+/g, '');
  const text = squash(profile.resumes[lang]?.text ?? '');
  const at = new Map<Titled, number>();
  for (const f of fields) {
    if (f.lang !== lang || !(f.section in TITLES) || f.entry || !text) continue;
    const quote = squash(f.quote ?? ''); const i = quote ? text.indexOf(quote) : -1;
    const section = f.section as Titled;
    if (i >= 0 && i < (at.get(section) ?? Infinity)) at.set(section, i);
  }
  const all = Object.keys(TITLES) as Titled[];
  const order = all.filter((s) => at.has(s)).sort((a, b) => at.get(a)! - at.get(b)!);
  for (const [n, s] of all.entries()) {
    if (at.has(s)) continue;
    const before = all.slice(0, n).findLast((x) => order.includes(x));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, s);
  }
  return order;
}

/** 这种语言自己的条目，按显示的先后。只剩共用格（另一种语言那条的项目链接）的不算 */
export const ownEntries = (fields: readonly ProfileField[], section: FieldSection, lang: Lang): Entry[] =>
  inOrder(entriesIn(fields, section, lang).filter((e) => section === 'basic' || section === 'link' || e.fields.some((f) => f.lang === lang && f.value.trim())));

const field = (entry: Entry, key: string): ProfileField | undefined => entry.fields.find((f) => f.key === key && f.value.trim());
const text = (entry: Entry, key: string) => field(entry, key)?.value.trim() ?? '';
const ids = (entry: Entry, keys: readonly string[]) => keys.flatMap((key) => field(entry, key)?.id ?? []);
const parts = (entry: Entry, keys: readonly string[]) => Object.fromEntries(keys.flatMap((key) => (text(entry, key) ? [[key, text(entry, key)]] : [])));
const dates = (entry: Entry, by = ' – ') => [text(entry, 'start'), text(entry, 'end')].filter(Boolean).join(by);

/** 一段多行文字：一行一条，哪几行画圆点照 descriptionLines */
function block(entry: Entry, key: string, unmarked = true): ResumeLine[] {
  const f = field(entry, key);
  if (!f) return [];
  const lines = descriptionLines(f.value); const marked = lines.some((x) => /^\s*[-•·*]\s/.test(f.value.slice(f.value.lastIndexOf('\n', x.start - 1) + 1, x.start)));
  return lines.map(({ start, end, bullet: drawn }) => {
    const bullet = drawn && (unmarked || marked);
    const raw = f.value.slice(f.value.lastIndexOf('\n', start - 1) + 1, end).trim(); const body = f.value.slice(start, end).trim();
    return { kind: bullet ? 'bullet' : 'text', text: body, fieldIds: [f.id], ...(raw !== body ? { raw } : {}) };
  });
}
const plain = (entry: Entry, key: string): ResumeLine[] => {
  const f = field(entry, key);
  return f ? f.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => ({ kind: 'text', text: line, fieldIds: [f.id] })) : [];
};

// ---------- 照原简历的写法（2026-12-16 产品负责人定） ----------
// 原文里分隔符、小标签、获奖写在哪，都看导入的原文和识别时的原句（quote），不调模型。按段取一次，这一段手动改过、加过的条目也照这个写法。

/** 这一格在原文里的位置：先找原句，再在原句里找这一格的值。找不到（手动加的、改过的）返回 undefined */
function spotOf(original: string, f: ProfileField | undefined): { start: number; end: number } | undefined {
  const quote = f?.quote?.trim(); const value = f?.value.trim();
  if (!original || !quote || !value) return;
  const at = original.indexOf(quote); const start = at < 0 ? -1 : original.indexOf(value, at);
  return start < 0 || start + value.length > at + quote.length ? undefined : { start, end: start + value.length };
}
const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;
/** 同一行里两格中间的分隔符（「|」「-」这类，不含字母数字），中间隔着别的字或换了行就不算 */
function between(original: string, a: { end: number } | undefined, b: { start: number } | undefined): string | undefined {
  if (!a || !b || b.start < a.end) return;
  const raw = original.slice(a.end, b.start);
  const mark = raw.trim();
  // 括号是把职位括起来，不是分隔
  return !/[\r\n]/.test(raw) && mark.length > 0 && [...mark].length <= 3 && !/[\p{L}\p{N}()（）[\]【】]/u.test(mark) ? mark : undefined;
}
/** 这一格前面的小标签，例如「相关课程：」；行首到这一格之间只有它（或者前面隔着「|」）才算 */
function labelBefore(original: string, spot: { start: number } | undefined): string | undefined {
  if (!spot) return;
  const head = original.slice(lineStart(original, spot.start), spot.start);
  const m = /(?:^|[|｜]\s*)([^\s|｜，。,.;；:：][^|｜，。,.;；:：]{0,23}?)\s*([:：])\s*$/u.exec(head);
  return m ? `${m[1]!.trim()}${m[2] === ':' ? ': ' : m[2]}` : undefined;
}
/**
 * 一行开头的小标题（「数据采集与ETL建设：」「项目概览：」「Tech stack:」），排版时加粗，常见的简历都这么写。
 * 返回小标题连冒号有几个字，没有返回 0。冒号前面不能有逗号句号，不能只是数字（时间）或网址开头；英文最多 5 个词
 */
export function leadOf(text: string): number {
  const m = /^([^\s，。,.;；:：|｜][^，。,;；:：|｜]{0,23}?)\s*[:：](?=\s*\S)/u.exec(text);
  if (!m || !/\p{L}/u.test(m[1]!) || /^(?:https?|www|mailto)$/i.test(m[1]!) || (!/[\u4e00-\u9fff]/u.test(m[1]!) && m[1]!.trim().split(/\s+/).length > 5)) return 0;
  return m[0].length;
}
/** 分隔符两边放不放空格：中文标点不放，「,」「;」后面放一个，其余两边各一个 */
export const spaced = (sep: string): string => (/^[　-〿＀-￯、]+$/u.test(sep) ? sep : /^[,;]$/.test(sep) ? `${sep} ` : ` ${sep} `);

/** 一段经历的标题行在原文里怎么摆。名称和职位都在原文里找到了才算 */
function layoutOf(original: string, org: Spot | undefined, role: Spot | undefined, date: Spot | undefined, place: Spot | undefined): EntryLayout | undefined {
  if (!org || !role) return;
  const row = (at: number) => lineStart(original, at); const [a, b] = role.start < org.start ? [role, org] : [org, role];
  // 第二格在第一格的下一行才算另起一行；隔得更远的（职位是从下面的要点里认出来的）看不出怎么摆
  const split = row(a.start) !== row(b.start);
  if (split && (row(b.start) !== original.indexOf('\n', a.start) + 1 || BULLET_LINE.test(original.slice(row(b.start), b.start + 1)))) return;
  const rowOf = (x: Spot | undefined): 1 | 2 | undefined => (!x || !split ? undefined : row(x.start) === row(a.start) ? 1 : row(x.start) === row(b.start) ? 2 : undefined);
  const out: EntryLayout = { ...(role.start < org.start ? { first: 'role' } : {}), split, ...(rowOf(date) ? { date: rowOf(date) } : {}), ...(rowOf(place) ? { place: rowOf(place) } : {}), ...(place && date && place.start < date.start ? { placeFirst: true } : {}) };
  return out;
}
type Spot = { start: number; end: number };
/**
 * 各段在原文里的标题：这一段每个字段上面最近的段标题都是同一个，而且那个标题下面最先出现的就是这一段，才用它。
 * 一段里的条目原文分在几个标题下面（例如「实践经历」「科研经历」都认成了项目），用平常的叫法。
 */
function titlesOf(fields: readonly ProfileField[], original: string, lang: Lang): Partial<Record<FieldSection, string>> {
  const heads = [...original.matchAll(/[^\r\n]+/g)].filter((m) => SECTION_TITLE.test(m[0].trim().normalize('NFKC'))).map((m) => ({ at: m.index, text: m[0].trim().replace(/\s*[:：]$/, '') }));
  const spots = new Map<FieldSection, number[]>();
  for (const f of fields) {
    if (f.lang !== lang || !(f.section in TITLES)) continue;
    const at = spotOf(original, f)?.start; if (at !== undefined) spots.set(f.section, [...(spots.get(f.section) ?? []), at]);
  }
  const headOf = (at: number) => heads.findLast((h) => h.at < at);
  const out: Partial<Record<FieldSection, string>> = {};
  for (const [section, list] of spots) {
    const mine = new Set(list.map(headOf)); const head = [...mine][0];
    if (mine.size !== 1 || !head) continue;
    const firstAfter = Math.min(...[...spots.values()].flat().filter((at) => at > head.at));
    if (list.includes(firstAfter)) out[section] = head.text;
  }
  return out;
}
interface Style {
  /** 各段名称和职位之间、专业和学位之间、起止时间之间的分隔符 */
  sep: Partial<Record<FieldSection, string>>; join: Partial<Record<FieldSection, string>>; dates: Partial<Record<FieldSection, string>>;
  courses?: string;
  layout: Partial<Record<FieldSection, EntryLayout>>;
  /** 原文里这一段的标题，例如「Technical Skills」「科研经历」 */
  titles: Partial<Record<FieldSection, string>>;
  /** 获奖写成一行，放在 host 那一条下面 */
  awards?: { label: string; sep?: string; host: { section: FieldSection; index: number } };
}
const ENTRY_KEYS: Partial<Record<FieldSection, [string, string, string?]>> = { education: ['school', 'major', 'degree'], experience: ['company', 'title'], project: ['name', 'role'] };
function styleOf(fields: readonly ProfileField[], original: string, lang: Lang): Style {
  const style: Style = { sep: {}, join: {}, dates: {}, layout: {}, titles: {} };
  if (!original) return style;
  const spot = (e: Entry, key: string) => spotOf(original, e.fields.find((f) => f.key === key));
  const first = <T>(list: readonly Entry[], pick: (e: Entry) => T | undefined) => list.map(pick).find((x) => x !== undefined);
  for (const [section, [org, role, degree]] of Object.entries(ENTRY_KEYS) as [FieldSection, [string, string, string?]][]) {
    const list = entriesIn(fields, section, lang);
    const sep = first(list, (e) => between(original, spot(e, org), spot(e, role) ?? (degree ? spot(e, degree) : undefined)));
    if (sep) style.sep[section] = sep;
    const join = degree && first(list, (e) => between(original, spot(e, role), spot(e, degree)));
    if (join) style.join[section] = join;
    const dates = first(list, (e) => { const a = spot(e, 'start'); const b = spot(e, 'end'); return a && b && b.start >= a.end && !/[\r\n]/.test(original.slice(a.end, b.start)) && original.slice(a.end, b.start).trim().length <= 3 && !/[\p{N}]/u.test(original.slice(a.end, b.start)) ? original.slice(a.end, b.start).replace(/\s+/g, ' ') : undefined; });
    if (dates) style.dates[section] = dates;
    const layout = first(list, (e) => layoutOf(original, spot(e, org), degree ? [spot(e, role), spot(e, degree)].filter((x) => !!x).sort((a, b) => a!.start - b!.start)[0] : spot(e, role), spot(e, 'start') ?? spot(e, 'end'), spot(e, 'location')));
    if (layout) style.layout[section] = layout;
  }
  style.titles = titlesOf(fields, original, lang);
  style.courses = first(entriesIn(fields, 'education', lang), (e) => labelBefore(original, spot(e, 'courses')));
  // 获奖：至少有一项和小标签同在一行（不是单独一段、一项一行），整行放在原文里它前面那一条下面
  const awards = entriesIn(fields, 'award', lang).flatMap((e) => spot(e, 'award') ?? []).sort((a, b) => a.start - b.start);
  const label = labelBefore(original, awards[0]);
  if (label) {
    const row = lineStart(original, awards[0]!.start);
    const sep = awards[1] && lineStart(original, awards[1].start) === row ? between(original, awards[0], awards[1]) : undefined;
    let host: { section: FieldSection; index: number } | undefined; let near = -1;
    for (const f of fields) {
      if (f.section === 'award' || f.section === 'basic' || f.section === 'link' || (f.lang !== lang && f.lang !== 'shared')) continue;
      const at = spotOf(original, f)?.start ?? -1;
      if (at >= 0 && at < row && at > near) { near = at; host = { section: f.section, index: f.index }; }
    }
    if (host) style.awards = { label, ...(sep ? { sep } : {}), host };
  }
  return style;
}

export function composeResume(profile: Profile, lang: Lang): ComposedResume {
  const { fields } = normalizeProfile(profile); const zh = lang === 'zh';
  const style = styleOf(fields, profile.resumes[lang]?.text ?? '', lang);
  // 中英共用的那几格（项目链接）按位置跟着这种语言的条目走；只有共用格、没有这种语言内容的位置不印
  const list = (section: FieldSection) => ownEntries(fields, section, lang);
  const basic: Entry = { section: 'basic', index: 0, fields: list('basic').flatMap((e) => e.fields) };
  const head = (section: FieldSection, e: Entry, org: string, role: string, keys: string[], kept: string[]): ResumeLine => ({
    kind: 'entry', org, role, date: dates(e, style.dates[section] ?? ' – '), fieldIds: ids(e, [...keys, 'location']), parts: parts(e, [...kept, 'location']), ...(style.sep[section] ? { sep: style.sep[section] } : {}),
    ...(text(e, 'location') ? { place: text(e, 'location') } : {}), ...(style.layout[section] ? { layout: style.layout[section] } : {}) });
  const awardText = (e: Entry) => [text(e, 'award'), text(e, 'issuer'), text(e, 'date')].filter(Boolean).join(zh ? '，' : ', ');
  const items: Record<keyof typeof TITLES, ResumeLine[]> = {
    intro: list('intro').flatMap((e) => plain(e, 'summary')),
    education: list('education').flatMap((e) => {
      const join = style.join.education ? spaced(style.join.education) : ' ';
      const role = zh || style.join.education ? [text(e, 'major'), text(e, 'degree')].filter(Boolean).join(join) : [text(e, 'degree'), text(e, 'major')].filter(Boolean).join(' in ');
      const more = [text(e, 'gpa') && `GPA ${text(e, 'gpa')}`, text(e, 'courses') && `${style.courses ?? (zh ? '主修课程：' : 'Courses: ')}${text(e, 'courses').replace(/\s*\n\s*/g, ' ')}`].filter(Boolean).join(' | ');
      return [{ ...head('education', e, text(e, 'school'), role, ['school', 'major', 'degree', 'start', 'end'], ['major', 'degree', 'start', 'end']), ...(style.join.education ? { join: style.join.education } : {}) },
        ...(more ? [{ kind: 'text', text: more, fieldIds: ids(e, ['gpa', 'courses']), parts: parts(e, ['gpa', 'courses']) } as const] : []), ...block(e, 'note')];
    }),
    experience: list('experience').flatMap((e) => [head('experience', e, text(e, 'company'), text(e, 'title'), ['company', 'title', 'start', 'end'], ['start', 'end']), ...block(e, 'description')]),
    project: list('project').flatMap((e) => {
      const role = text(e, 'role');
      return [head('project', e, text(e, 'name'), role && zh && !style.sep.project ? `（${role}）` : role, ['name', 'role', 'start', 'end'], ['start', 'end']),
        ...(text(e, 'link') ? [{ kind: 'text', text: text(e, 'link'), fieldIds: ids(e, ['link']), parts: parts(e, ['link']) } as const] : []), ...block(e, 'description')];
    }),
    // 技能行首带「- 」的画成圆点，不带的照旧是普通一行
    skill: list('skill').flatMap((e) => block(e, 'skills', false)),
    award: style.awards ? [] : list('award').map((e) => ({ kind: 'text', text: awardText(e), fieldIds: ids(e, ['award', 'issuer', 'date']), parts: parts(e, ['issuer', 'date']) })),
    language: list('language').map((e) => {
      const name = text(e, 'name'); const more = [text(e, 'level'), text(e, 'score')].filter(Boolean).join(zh ? '，' : ', ');
      return { kind: 'text', text: [name, more].filter(Boolean).join(zh ? '：' : ': '), fieldIds: ids(e, ['name', 'level', 'score']) };
    }),
  };
  if (style.awards) {
    // 获奖照原文写成一行，跟在原文里它前面那一条的最后一行后面；那一条没了就放在那段最后
    const { label, sep, host } = style.awards; const awards = list('award');
    const line: ResumeLine = { kind: 'text', text: `${label}${awards.map(awardText).join(spaced(sep ?? (zh ? '，' : ',')))}`, fieldIds: awards.flatMap((e) => ids(e, ['award', 'issuer', 'date'])), of: 'award', label, sep: sep ?? (zh ? '，' : ',') };
    const owner = new Set(list(host.section).find((e) => e.index === host.index)?.fields.map((f) => f.id));
    const into = items[host.section as Titled]; const at = into ? into.findLastIndex((x) => x.fieldIds.some((id) => owner.has(id))) : -1;
    if (awards.length && into?.length) into.splice(at < 0 ? into.length : at + 1, 0, line); else if (awards.length) items.award = [line];
  }
  return {
    lang,
    name: text(basic, 'name'),
    contact: [text(basic, 'phone') && `${zh ? '电话：' : 'Phone: '}${text(basic, 'phone')}`, text(basic, 'email') && `${zh ? '邮箱：' : 'Email: '}${text(basic, 'email')}`,
      text(basic, 'city'), ...list('link').map((e) => text(e, 'url').replace(/^https?:\/\//i, ''))].filter(Boolean),
    sections: sectionOrder(profile, lang).filter((section) => items[section].length).map((section) => ({ section, title: style.titles[section] ?? TITLES[section][lang], items: items[section] })),
  };
}

/** 一行写成文字。经历里用户自己打的「- 」留着，这样改动的原句在字段里也逐字找得到 */
/** 经历标题行写成一行字：和印出来的一样，名称和职位之间有原文的分隔符就带上 */
export const entryText = (line: EntryHead): string => {
  const { first, second } = entryRows(line, 'zh'); const a = line[first]; const b = line[second];
  return [line.sep && a && b ? `${a}${spaced(line.sep)}${b}` : [a, b].filter(Boolean).join(' '), ...(line.layout?.placeFirst ? [line.place, line.date] : [line.date, line.place])].filter(Boolean).join(' ');
};
const lineText = (line: ResumeLine): string => (line.kind === 'entry' ? entryText(line) : line.raw ?? line.text);
export function composedText(resume: ComposedResume): string {
  const head = [resume.name, resume.contact.join(' | ')].filter(Boolean).join('\n');
  return [head, ...resume.sections.map((s) => [s.title, ...s.items.map(lineText).filter(Boolean)].join('\n'))].filter(Boolean).join('\n\n');
}

/**
 * 这种语言的简历文字，所有生成内容以它为准。没有就是空的。
 * 导入了、但一条都没识别出来（识别失败）时，接着用导入的文字，免得什么都生成不了；这时手动加的条目放在前面。
 */
export function resumeText(profile: Profile, lang: Lang): string {
  const imported = profile.resumes[lang]?.text ?? '';
  if (!hasEntries(profile, lang)) return imported;
  const own = composedText(composeResume(profile, lang));
  return notRecognized(profile, lang) ? `${own}\n\n${imported}` : own;
}

// ---------- 改动清单对照哪份文字 ----------

/**
 * 这份改动清单的原句在哪份文字里找：2026-12-16 起生成的（basis = entries）和还没生成时，用条目拼成的简历；
 * 更早的清单是照导入的原文写的，仍在导入的原文里找（ADR 0005）。
 * fields 的 quote 换成字段在那份文字里所在的一行，给 mapChangesToFields 区分同名的学校、公司。
 */
export function tailoringBase(profile: Profile, lang: Lang, tailoring?: Pick<TailoringResult, 'basis'>): { text: string; profile: Pick<Profile, 'resumes' | 'fields'> } {
  const now = normalizeProfile(profile); const imported = now.resumes[lang];
  if ((tailoring && tailoring.basis !== 'entries' && imported) || !hasEntries(now, lang)) return { text: imported?.text ?? '', profile: now };
  const composed = composeResume(now, lang); const whole = resumeText(now, lang);
  const lines = new Map<string, string>();
  for (const line of composed.sections.flatMap((s) => s.items)) for (const id of line.fieldIds) if (line.kind === 'entry') lines.set(id, lineText(line));
  return {
    text: whole,
    profile: {
      resumes: { [lang]: { lang, text: whole, origin: 'paste', warnings: [], importedAt: imported?.importedAt ?? '' } },
      fields: now.fields.map((f) => ({ ...f, quote: lines.get(f.id) ?? '' })),
    },
  };
}

// ---------- 出处 ----------

/**
 * 把用户资料转成可引用的出处。所有模块都用这个函数，保证 sourceId 一致。
 * 简历是用条目拼成的（resumeText）。shared 字段按两种语言各出一条。
 * 网申常用资料（formInfo）是用户本人填的，算 profile_field，按两种语言各出一条，id 形如 `field:form.hukou:zh`。
 */
export function profileToSources(input: Profile): Source[] {
  const profile = normalizeProfile(input); const out: Source[] = [];
  for (const lang of ['zh', 'en'] as const) {
    const whole = resumeText(profile, lang);
    if (whole) out.push({ id: sourceId.resume(lang), kind: 'resume', lang, text: whole });
  }
  for (const f of profile.fields) {
    if (!f.value.trim()) continue;
    const langs: Lang[] = f.lang === 'shared' ? ['zh', 'en'] : [f.lang];
    for (const lang of langs) {
      const id = f.lang === 'shared' ? `${sourceId.profileField(f.id)}:${lang}` : sourceId.profileField(f.id);
      out.push({ id, kind: 'profile_field', lang, text: f.value });
    }
  }
  out.push(...formSources(profile));
  for (const t of profile.thoughts) {
    out.push({ id: sourceId.profileThought(t.id), kind: 'profile_thought', lang: t.lang, text: t.text });
  }
  for (const n of profile.deepNotes) {
    for (const item of n.items) {
      out.push({ id: sourceId.deepNote(n.id, item.id), kind: 'deep_notes', lang: 'zh', text: item.text, ownership: item.ownership });
    }
  }
  return out;
}
function formSources(profile: Profile): Source[] {
  return FORM_INFO_KEYS.flatMap((key) => {
    const value = profile.formInfo?.[key]?.trim();
    return value ? (['zh', 'en'] as const).map((lang): Source => ({ id: `${sourceId.profileField(formInfoFieldId(key))}:${lang}`, kind: 'profile_field', lang, text: value })) : [];
  });
}

/** 显示出处时用：以前生成的内容引用的是导入的原文，和搬进条目之前的 GitHub、LinkedIn、语言成绩，也要找得到 */
export function citationSources(profile: Profile): Map<string, Source> {
  const old = legacyView(profile);
  const out = new Map(formSources(old).map((s) => [s.id, s]));
  for (const f of old.fields) {
    if (f.section === 'basic' && f.lang === 'shared') for (const lang of ['zh', 'en'] as const) out.set(`${sourceId.profileField(f.id)}:${lang}`, { id: `${sourceId.profileField(f.id)}:${lang}`, kind: 'profile_field', lang, text: f.value });
  }
  for (const s of profileToSources(profile)) out.set(s.id, s);
  for (const lang of ['zh', 'en'] as const) {
    const id = sourceId.resume(lang); const imported = profile.resumes[lang]?.text; const now = out.get(id);
    if (imported && now && now.text !== imported) out.set(id, { ...now, text: `${now.text}\n\n${imported}` });
  }
  return out;
}

// ---------- 导入的文字里没进条目的行 ----------

const SECTION_TITLE = /^(?:[一二三四五六七八九十\d]{1,2}[.、．)）]\s*)?(?:个人(?:信息|资料|简介|总结|优势|评价|简历)|基本(?:信息|资料)|联系方式|求职简历|简历|自我(?:评价|介绍)|教育(?:背景|经历|信息)|主修课程|(?:工作|实习|实践|项目|科研|研究|校园|社团|竞赛|学术)(?:经历|经验|实践|背景)|(?:工作|实习|项目)(?:与|和|及)(?:工作|实习|项目|科研)经[历验]|(?:专业|个人|核心|职业|其他)?技能(?:证书|特长|与证书|和证书)?|(?:获奖|荣誉|奖项|所获荣誉|奖励)(?:情况|经历|奖项|证书|与证书)?|荣誉奖项|证书(?:与获奖|和获奖|与奖项|荣誉)?|资格证书|语言(?:能力|水平|成绩)?|外语(?:能力|水平)?|链接|个人链接|作品(?:集)?|其他(?:信息)?|resume|curriculum vitae|cv|(?:professional |personal |career )?(?:summary|profile|objective)|about(?: me)?|contact(?: information)?|education(?:al background)?(?: (?:&|and) (?:honou?rs|awards))?|academic background|(?:work |professional |internship |research |project |relevant |employment )?(?:experiences?|history)|internships?|employment|(?:personal |academic |selected |key )?projects?|(?:technical |professional |core |other )?skills(?: (?:&|and) (?:interests|tools|languages|certifications))?|(?:honou?rs?|awards?|certifications?|certificates?)(?: (?:&|and) (?:honou?rs?|awards?|certifications?|certificates?))?|languages?|links?|publications?|additional information|others?)\s*[:：]?$/iu;
/** 夹在内容之间的叫法和连接词，不算漏认 */
const LABEL = /^(?:电话|手机|手机号|联系电话|联系方式|邮箱|电子邮箱|邮件|现居|现居地|所在地|所在城市|城市|地址|姓名|个人网站|个人主页|主页|博客|网站|领英|链接|项目链接|项目地址|绩点|平均绩点|学分绩|gpa|专业|学历|学位|主修|主修课程|相关课程|核心课程|课程|技能|专业技能|语言|外语|英语|证书|奖项|获奖|至|到|于|phone|tel|telephone|mobile|e-?mail|location|address|city|name|github|linkedin|website|portfolio|blog|link|url|major|degree|coursework|(?:relevant |key |core |selected )?course(?:work|s)?|skills?|languages?|in|of|at|and|to|from|the|with|by|as)$/iu;

/**
 * 导入的文字里，哪几行有内容没进任何条目。原样返回整行，按原来的先后；拿不准的算没认出来。
 * 只有分段标题，以及「电话：」「GPA」这类叫法、连接词不算。
 */
/** 原文每个字被哪个字段盖住（字段的序号），没盖住是 -1 */
function coverOf(whole: string, fields: readonly Pick<ProfileField, 'value' | 'quote'>[]): Int32Array {
  const folded = foldText(whole); const covered = new Int32Array(whole.length).fill(-1);
  fields.forEach((f, n) => {
    // 名称这类网页上没写、读旧数据时补的，在原文里找不到，自然不算
    const spans = valueSpans(folded.s, foldText(f.quote).s, foldText(f.value).s);
    for (const [s, e] of spans) for (let i = s; i < e; i++) covered[folded.at[i]!] = n;
  });
  return covered;
}

const BULLET_LINE = /^\s*[-•·*]\s/;
/**
 * 识别时漏掉的要点补回去：紧跟在某段经历（教育、实习、项目）下面、带圆点、一个字都没进任何字段的几行，
 * 接到这段经历的描述（教育是补充说明）后面。都是原文里连着的整行，不改一个字。
 * 为什么（2026-12-17）：同一份简历识别两次，模型有一次把两个项目下面的要点全漏了，结果导出的简历只剩项目名。
 */
export function attachLeftovers(whole: string, fields: readonly ProfileField[], lang: Lang): ProfileField[] {
  const covered = coverOf(whole, fields); let out = [...fields];
  let owner: { section: FieldSection; index: number } | undefined; let run: { start: number; end: number } | undefined;
  const flush = () => {
    if (owner && run) {
      const { section, index } = owner; const key = section === 'education' ? 'note' : 'description';
      const there = out.find((f) => f.section === section && f.index === index && f.key === key && f.lang === lang);
      const add = whole.slice(run.start, run.end);
      if (!there) out.push({ id: fieldId(lang, section, index, key), section, index, key, value: add, quote: add, lang });
      else {
        // 原来的描述要正好在这几行上面，连起来还是原文里连着的一段
        const at = whole.lastIndexOf(there.value, run.start); const quoteAt = whole.lastIndexOf(there.quote, run.start);
        if (at >= 0 && !whole.slice(at + there.value.length, run.start).trim()) {
          const from = quoteAt >= 0 && quoteAt <= at ? quoteAt : at;
          out = out.map((f) => (f === there ? { ...f, value: whole.slice(at, run!.end), quote: whole.slice(from, run!.end) } : f));
        }
      }
    }
    run = undefined;
  };
  for (const m of whole.matchAll(/[^\r\n]+/g)) {
    const line = m[0]; if (!line.trim()) continue;
    const by = new Set<number>(); for (let i = 0; i < line.length; i++) if (covered[m.index + i]! >= 0) by.add(covered[m.index + i]!);
    if (!by.size) {
      if (owner && BULLET_LINE.test(line)) run = { start: run?.start ?? m.index, end: m.index + line.length };
      else { flush(); owner = undefined; }
      continue;
    }
    flush();
    const entries = new Map([...by].map((n) => fields[n]!).filter((f) => ['education', 'experience', 'project'].includes(f.section) && f.lang === lang).map((f) => [`${f.section}.${f.index}`, { section: f.section, index: f.index }]));
    owner = entries.size === 1 ? [...entries.values()][0] : undefined;
  }
  flush();
  return out;
}

export function unrecognizedLines(whole: string, fields: readonly Pick<ProfileField, 'value' | 'quote'>[]): string[] {
  const covered = coverOf(whole, fields);
  const out: string[] = [];
  for (const match of whole.matchAll(/[^\r\n]+/g)) {
    const line = match[0].trim();
    if (!line || !/[\p{L}\p{N}]/u.test(line) || SECTION_TITLE.test(line.normalize('NFKC'))) continue;
    // 盖住的换成分隔符，剩下的一小段一小段看
    let left = ''; let any = false;
    for (let i = 0; i < match[0].length; i++) { const on = covered[match.index + i]! >= 0; any ||= on; left += on ? '\u0000' : match[0][i]!; }
    const pieces = left.normalize('NFKC').split(/[\u0000|｜·•,，;；:：()[\]【】/\t]+/u).map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%+#]+$/gu, '')).filter((p) => /[\p{L}\p{N}]/u.test(p));
    // 「编程语言：Python、SQL」只取了冒号后面的，前面那个叫法不算漏
    const named = (p: string) => new RegExp(`${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]\\s*\u0000`, 'u').test(left.normalize('NFKC')) && [...p].length <= 20;
    if (!any || pieces.some((p) => !LABEL.test(p) && !named(p))) out.push(line);
  }
  return out;
}
