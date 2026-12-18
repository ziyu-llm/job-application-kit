// 简历：导入过原文的照原文的段和行排（layoutResume，任务单 20，ADR 0012），没导入过的用「我的资料」的条目拼（composeResume，ADR 0010）。
// 发给模型的、改简历页上的、排 PDF 的都用 resumeOf 这一份，别处不另写拼法。
import type { Lang } from './common';
import { entriesIn, hasEntries, inOrder, notRecognized, legacyView, normalizeProfile, type Entry } from './entries';
import type { TailoringResult } from './job';
import { fieldId, FORM_INFO_KEYS, formInfoFieldId, type FieldSection, type LineMark, type Profile, type ProfileField } from './profile';
import { sourceId, type Source } from './source';
import { descriptionLines, foldText, valueSpans } from './tailor-map';

// ---------- 拼简历 ----------

/** 简历上的一行。entry 是经历的标题行；bullet 带圆点；text 是普通一行。fieldIds 说明这一行用了哪几个字段 */
export type ResumeLine = { fieldIds: string[]; /** 几格拼成一行时，拼的时候各格是什么。照定稿填网申时靠它拆回去 */ parts?: Record<string, string> } & (
  | { kind: 'entry'; org: string; role: string; date: string; /** 原文里名称和职位（专业）之间的分隔符，例如「|」；没有就照平常排 */ sep?: string; /** 职位那格是专业、学位两格拼的：拼的时候中间放的什么 */ join?: string;
    /** 地点（location 那格），没有就不印 */ place?: string; /** 地点和时间在同一行时，原文两者中间的分隔符，例如「|」 */ rsep?: string; /** 照原文怎么摆，见 entryRows；没有就照平常排 */ layout?: EntryLayout;
    /** role 不是哪一格，是原文标题行上剩下的字（例如项目名后面的技术栈）。填网申时不拿去当职位 */ free?: true;
    /** 原件上这几格是加粗的（任务单 21）；没有这一项的照模板，见 entryBold */ strong?: EntryCell[] }
  | { kind: 'bullet' | 'text'; text: string; /** 行首带着用户自己打的「- 」等符号时，原样的那一行 */ raw?: string;
    /** 原件上这一行加粗的几段字（任务单 21）；没有这一项的照 lineLead 的规则只加粗行首小标题，见 boldSpans */ bold?: string[];
    /** 原件上这一行末尾靠右对齐的那一截（任务单 22：没认成经历标题的行，时间、地点也照原件放右边）。text 里照样有这一截，见 rightCut */ right?: string;
    /** 获奖照原文写成一行、放在别的段里（例如教育背景下面「荣誉奖项：A，B」）：of 是 award，label 是行首的叫法，sep 是各项之间的分隔 */ of?: 'award'; label?: string; sep?: string;
    /** 原文里有、但没对上「我的资料」任何一格的行（layoutResume）。只印在简历上，填网申时不拿去填；用户在纸上新加的行没有这个记号 */ free?: true }
);
/** 经历标题行照原文怎么摆（2026-12-17）：职位在前、职位另起一行、时间和地点各在第几行、同一行时地点在时间前面 */
export interface EntryLayout { first?: 'role'; split?: boolean; date?: 1 | 2; place?: 1 | 2; placeFirst?: boolean }
type EntryCell = 'org' | 'role' | 'date' | 'place';
type EntryHead = { org: string; role: string; date: string; place?: string; sep?: string; rsep?: string; layout?: EntryLayout; strong?: readonly EntryCell[] };
/**
 * 经历标题行哪几格加粗，PDF 和改简历页的纸面共用。原件上读到的（strong）照原件；分隔符跟着它前面那格（「远帆科技 |」「Fargo, ND |」）。
 * 没读到的照模板：第一行开头那格加粗；中文第二格和它同一行的，连同分隔符也加粗。
 */
export function entryBold(line: EntryHead, lang: Lang): Record<EntryCell | 'sep' | 'rsep', boolean> {
  const { first, second, split } = entryRows(line, lang);
  if (line.strong) {
    const on = new Set(line.strong); const placeFirst = !!line.layout?.placeFirst;
    return { org: on.has('org'), role: on.has('role'), date: on.has('date'), place: on.has('place'), sep: on.has(first), rsep: on.has(placeFirst ? 'place' : 'date') };
  }
  const inline = lang === 'zh' && !split;
  return { [first]: true, [second]: inline, sep: inline, date: false, place: false, rsep: false } as Record<EntryCell | 'sep' | 'rsep', boolean>;
}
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
/**
 * 简历上的一段。section 是这段主要是哪一类（填网申、加一句时画不画圆点用）；照原文排的（layoutResume）一类可以有几段，
 * 所以另有 key 区分，例如「实践经历」「科研经历」都是 project。title 为空的段不印标题（原文写在第一个标题前面的内容）
 */
export interface ResumeSection { section: FieldSection; title: string; items: ResumeLine[]; /** 照原文排的段才有，一份简历里不重复 */ key?: string }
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
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const URL_ONLY = /^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#]\S*)?$/i;
/** 整行就是一个网址，或者里面有邮箱：点得开的链接；不是返回 null */
export function linkOf(text: string): string | null {
  const email = text.match(EMAIL)?.[0];
  if (email && !text.includes('/')) return `mailto:${email}`;
  return URL_ONLY.test(text) && /[a-z]/i.test(text) ? (/^https?:/i.test(text) ? text : `https://${text}`) : null;
}
/**
 * 一行开头加粗的小标题有几个字。导出（resume-pdf/doc.ts）和改简历的纸面（PaperSheet）都用这一个，两边才一样。
 * 整行是链接的不加粗；句子里有「/」（「工作流/Agent」）照样加粗。
 */
/** 简历正文里的一行是不是链接：先得带「/」「@」或 www.，免得「Node.js」也算网址 */
export const lineLink = (text: string): string | null => (/@|\/|^www\./i.test(text) ? linkOf(text) : null);
export const lineLead = (text: string): number => (lineLink(text) ? 0 : leadOf(text));
/**
 * 这一行哪几段加粗，纸面和 PDF 共用（任务单 21）。原件上读到加粗的（bold）照原件；
 * 没读到的（粘贴的、以前导入的、用户自己加的一句）照 lineLead 只加粗行首小标题。
 * 改过的句子里原来加粗的字一个都不在了，照 lineLead 认新的小标题；原件这一行本来没加粗（bold 是空的）就不加粗。整行是链接的不加粗
 */
/** 这一行靠右的那一截从第几个字开始；改过以后末尾不再是它、或者左边没字了，就是 -1（整行照平常排） */
export function rightCut(text: string, right?: string): number {
  if (!right || !text.endsWith(right)) return -1;
  const cut = text.length - right.length;
  return text.slice(0, cut).trim() ? cut : -1;
}
export function boldSpans(text: string, bold?: readonly string[]): [number, number][] {
  if (lineLink(text)) return [];
  const rule = (): [number, number][] => { const lead = leadOf(text); return lead ? [[0, lead]] : []; };
  if (!bold) return rule();
  const out: [number, number][] = []; let from = 0;
  for (const b of bold) { const at = b ? text.indexOf(b, from) : -1; if (at < 0) continue; out.push([at, at + b.length]); from = at + b.length; }
  if (!out.length && bold.length) return rule();
  return out;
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
  const titles = titleLines(original, fields);
  const heads = [...original.matchAll(/[^\r\n]+/g)].filter((m) => titles.has(m.index)).map((m) => ({ at: m.index, text: m[0].trim().replace(/\s*[:：]$/, '') }));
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
  const own = composedText(resumeOf(profile, lang));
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
  const composed = resumeOf(now, lang); const whole = resumeText(now, lang);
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

const SECTION_TITLE = /^(?:[一二三四五六七八九十\d]{1,2}[.、．)）]\s*)?(?:个人(?:信息|资料|简介|总结|优势|评价|简历)|基本(?:信息|资料)|联系方式|求职简历|简历|自我(?:评价|介绍)|教育(?:背景|经历|信息)|主修课程|(?:工作|实习|实践|项目|科研|研究|校园|社团|竞赛|学术)(?:经历|经验|实践|背景)|(?:工作|实习|项目)(?:与|和|及)(?:工作|实习|项目|科研)经[历验]|(?:专业|个人|核心|职业|其他)?技能(?:证书|特长|与证书|和证书)?|(?:获奖|荣誉|奖项|所获荣誉|奖励)(?:情况|经历|奖项|证书|与证书)?|荣誉奖项|证书(?:与获奖|和获奖|与奖项|荣誉)?|资格证书|语言(?:能力|水平|成绩)?|外语(?:能力|水平)?|链接|个人链接|作品(?:集)?|其他(?:信息)?|附加信息|补充信息|(?:兴趣|个人)?爱好|志愿(?:者)?(?:经历|服务)|学生工作|社会实践|校园活动|论文发表|发表论文|resume|curriculum vitae|cv|(?:professional |personal |career )?(?:summary|profile|objective)|about(?: me)?|contact(?: information)?|education(?:al background)?(?: (?:&|and) (?:honou?rs|awards))?|academic background|(?:work |professional |internship |research |project |relevant |employment )?(?:experiences?|history)|internships?|employment|(?:personal |academic |selected |key )?projects?|(?:technical |professional |core |other )?skills(?: (?:&|and) (?:interests|tools|languages|certifications))?|(?:honou?rs?|awards?|certifications?|certificates?)(?: (?:&|and) (?:honou?rs?|awards?|certifications?|certificates?))?|languages?|links?|publications?|additional information|others?|(?:extracurricular |leadership (?:&|and) )?activities|leadership(?: experience)?|volunteer(?:ing)?(?: experience)?|interests|academic achievements|achievements|research)\s*[:：]?$/iu;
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

/** 像段标题的一行：短、不像句子（没有逗号句号、数字、网址），可以带编号和结尾的冒号 */
const TITLE_LIKE = /^(?:[一二三四五六七八九十\d]{1,2}[.、．)）]\s*)?([^\d，。,.;；:：!?！？@|｜()（）[\]【】•·●▪■◆]+?)\s*[:：]?$/u;
/**
 * 原文里哪几行是段标题（返回行首的位置）。常见的叫法（SECTION_TITLE）直接算；
 * 不在里面的（「技能与语言」「工具与外语」），一个字都没进任何格、像标题、紧挨着的上一行和下一行都进了格而且是两种内容（上面是项目、下面是技能）也算。
 * 要紧挨着：两栏的简历读出来一堆零散的短行（「A」「HTML •」），挨着的不是内容，不能当标题，不然下面没东西的段整段丢掉。
 * 为什么（2026-12-17）：只认常见叫法，没见过的段标题会被当成上一段的一行，整段都排进上一段。
 * 同一段里夹着的小标题（「主要工作」）上下是同一种内容，不算。
 */
function titleLines(whole: string, fields: readonly (Pick<ProfileField, 'value' | 'quote'> & Partial<Pick<ProfileField, 'section'>>)[]): Set<number> {
  const covered = coverOf(whole, fields);
  const lines = [...whole.matchAll(/[^\r\n]+/g)].filter((m) => m[0].trim()).map((m) => {
    const kinds = new Set<string>(); let bare = true;
    for (let i = 0; i < m[0].length; i++) { const n = covered[m.index + i]!; if (n >= 0) { bare = false; const k = fields[n]!.section; if (k) kinds.add(k); } }
    return { start: m.index, text: m[0].trim().normalize('NFKC'), kinds, bare };
  });
  const out = new Set<number>();
  lines.forEach((l, n) => {
    if (SECTION_TITLE.test(l.text)) { out.add(l.start); return; }
    const m = TITLE_LIKE.exec(l.text); const name = m?.[1]?.trim() ?? '';
    const short = /[\u4e00-\u9fff]/u.test(name) ? [...name].length >= 2 && [...name].length <= 12 : (name.match(/\p{L}/gu)?.length ?? 0) >= 3 && name.split(/\s+/).length <= 5 && name.length <= 40;
    if (!l.bare || !m || !short || !/\p{L}/u.test(name) || MARKED.test(l.text)) return;
    const above = lines[n - 1]; const below = lines[n + 1];
    if (above?.kinds.size && below?.kinds.size && ![...below.kinds].some((k) => above.kinds.has(k))) out.add(l.start);
  });
  return out;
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

export function unrecognizedLines(whole: string, fields: readonly (Pick<ProfileField, 'value' | 'quote'> & Partial<Pick<ProfileField, 'section'>>)[]): string[] {
  const covered = coverOf(whole, fields); const titles = titleLines(whole, fields);
  const out: string[] = [];
  for (const match of whole.matchAll(/[^\r\n]+/g)) {
    const line = match[0].trim();
    if (!line || !/[\p{L}\p{N}]/u.test(line) || titles.has(match.index)) continue;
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

// ---------- 照原简历的段和行（ADR 0012，任务单 20） ----------

/** 夹在两格中间、不算内容的字：空白和分隔符 */
const FILLER = /^[\s|｜·•,，;；:：/\\()（）[\]【】<>《》–—~～-]*$/u;
/** 行首的列表符号：「- 」「* 」「· 」后面要有空格（「***项目」不算），画出来的圆点可以不带 */
const MARKED = /^\s*(?:[-·*]\s+|[•●▪■◆]\s*)/u;
const MONTH = String.raw`(?:\d{4}(?:\s*[./年-]\s*\d{1,2}\s*月?)?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4})`;
/** 标题行末尾的起止时间，例如「2019.09-2023.06」「Sep 2022 – Present」 */
const DATE_TAIL = new RegExp(String.raw`(?:^|[\s|｜,，(（])(${MONTH}\s*(?:[-–—~～至到]|to)\s*(?:${MONTH}|至今|现在|present|now|current))\s*[)）]?$`, 'iu');

/**
 * 简历照导入的原文排：原文有哪几段、段标题怎么叫、每段下面哪几行、什么先后，就是什么样（2026-12-17 产品负责人定）。
 * 每行的字取原文；经历的标题行照旧拆成名称、职位、时间、地点（版式设置借 composeResume 的那一行，字全取原文，时间靠右），标题行上剩下的字也留着。
 * fieldIds 记着这一行盖住了原文里哪几个字段，有定稿的岗位填网申时靠它拆回去（final-fields.ts）。
 * 没导入原文，或者一条都没识别出来时返回 null，由调用的地方照旧用条目拼。
 */
export function layoutResume(profile: Profile, lang: Lang): ComposedResume | null {
  const original = profile.resumes[lang]?.text ?? '';
  const now = normalizeProfile(profile);
  if (!original.trim() || !hasEntries(now, lang) || notRecognized(now, lang)) return null;
  const fields = now.fields.filter((f) => (f.lang === lang || f.lang === 'shared') && f.quote?.trim());
  const covered = coverOf(original, fields);
  const composed = composeResume(profile, lang);
  const heads = composed.sections.flatMap((s) => s.items).filter((x): x is ResumeLine & { kind: 'entry' } => x.kind === 'entry');
  const lines = [...original.matchAll(/[^\r\n]+/g)].filter((m) => m[0].trim()).map((m) => {
    const ids = new Set<string>(); for (let i = 0; i < m[0].length; i++) { const n = covered[m.index + i]!; if (n >= 0) ids.add(fields[n]!.id); }
    return { start: m.index, text: m[0], ids };
  });
  // 原件上每一行怎么摆（任务单 21）。行数对不上（存的字后来变过）就都不用，照认出来的格子推断
  const marks = profile.resumes[lang]?.marks; const markAt = new Map<number, LineMark>();
  if (marks && marks.length === lines.length) lines.forEach((l, n) => markAt.set(l.start, marks[n]!));
  const titles = titleLines(original, fields); const isTitle = (l: { start: number }) => titles.has(l.start);
  const byId = new Map(fields.map((f) => [f.id, f]));
  // 每段经历的标题行：盖住名称、职位、时间、地点的头一两行（不带圆点；职位从要点里认出来的不算）
  const headAt = new Map<number, (typeof heads)[number]>(); const used = new Set<number>();
  // 原文里同一句出现两次（两段经历的「学生大使 昆山」一样）时，盖住它的可能是另一段的同名字段：键和值都一样的算这一段的
  const sameAs = (head: (typeof heads)[number]) => {
    const mine = head.fieldIds.map((id) => byId.get(id)).filter((f): f is ProfileField => !!f);
    return (id: string): string | undefined => { const f = byId.get(id); if (!f) return; if (head.fieldIds.includes(id)) return f.key; return mine.find((m) => m.key === f.key && m.value.trim() === f.value.trim())?.key; };
  };
  for (const head of heads) {
    const of = sameAs(head); const org = (l: (typeof lines)[number]) => [...l.ids].some((id) => ['school', 'company', 'name'].includes(head.fieldIds.includes(id) ? byId.get(id)!.key : ''));
    const ok = (l: (typeof lines)[number], n: number) => !used.has(n) && !MARKED.test(l.text) && !isTitle(l);
    // 先找盖着名称那一行；名称那一行已经是别的经历的标题行（两段写在同一行），这一段不另起标题行
    const named = lines.findIndex((l) => org(l));
    if (named >= 0 && used.has(named)) continue;
    const at = named >= 0 ? named : lines.findIndex((l, n) => ok(l, n) && [...l.ids].some((id) => head.fieldIds.includes(id)));
    if (at < 0 || !ok(lines[at]!, at)) continue;
    const mineOn = (n: number) => !!lines[n] && ok(lines[n]!, n) && [...lines[n]!.ids].some((id) => of(id) && !['description', 'note'].includes(of(id)!));
    // 职位写在名称上面一行（英文简历常见）：上一行也算标题行
    const top = at > 0 && mineOn(at - 1) && !headAt.has(at - 1) ? at - 1 : at;
    headAt.set(top, head); used.add(top); used.add(at);
    // 下面一行也是（职位、时间另起一行），最多三行
    if (mineOn(at + 1) && at + 1 - top < 3) used.add(at + 1);
  }
  const ORG = new Set(['school', 'company', 'name']); const ROLE = new Set(['title', 'role', 'major', 'degree']); const DATE = new Set(['start', 'end']);
  /**
   * 标题行取原文的字，左边照原文留着，名称那格是加粗的一格，后面的是第二格；右边放时间、地点。
   * 原件上哪一截靠右（导入时读到的 marks.right，任务单 21）就把哪一截放右边，不看认出来的是哪一格；没读到的（粘贴的、以前导入的）照认出来的时间、地点拆。
   * 同一行上别的字段盖住的字（「GPA:3.71」）照原文留在这一行，不另起一行。
   * 怎么摆（几行、时间和地点各在第几行）照这一段自己的标题行，不照别的段。
   */
  const headOf = (head: (typeof heads)[number], rows: number[]): ResumeLine & { kind: 'entry' } => {
    const of = sameAs(head); const HEAD_KEYS = new Set([...ORG, ...ROLE, ...DATE, 'location']);
    // 这段经历自己的链接写在名称那一行（「项目名（GitHub: …）」）：照原文留在这一行，不另起一行
    const self = byId.get(head.fieldIds[0] ?? ''); const ownLink = (f: ProfileField) => f.key === 'link' && !!self && f.section === self.section && f.index === self.index;
    // 这一格是这段经历的哪一格；别的字段盖住的是 null
    const keyAt = (at: number) => { const n = covered[at]!; if (n < 0) return undefined; const f = fields[n]!; return of(f.id) ?? (ownLink(f) ? 'link' : HEAD_KEYS.has(f.key) ? undefined : null); };
    const lefts: { text: string; row: number; org?: string }[] = []; let date = ''; let place = ''; let dateRow = 0; let placeRow = 0; let rsep = ''; let placeFirst = false; /** 时间那一行右边整截的字：时间旁边的字没认成地点时记着，后面的行另有地点就把它算回时间 */ let loose = '';
    const on = new Set<string>(); const others = new Set<string>();
    const clean = (t: string) => t.split('\u0000').map((x) => x.trim()).filter((x) => !FILLER.test(x)).join(' ').replace(/^[|｜,，;；/·•\s–—-]+|[|｜,，;；/·•\s–—-]+$/gu, '').trim();
    rows.forEach((n, row) => {
      const { start, text: raw } = lines[n]!; const kinds = [...raw].map((_, i) => keyAt(start + i));
      kinds.forEach((k, i) => { const n2 = covered[start + i]!; if (n2 < 0) return; if (k) on.add(fields[n2]!.id); else if (k === null) others.add(fields[n2]!.id); });
      const span = (pick: (k: string | null | undefined) => boolean, from = 0, to = raw.length) => { const at = kinds.flatMap((k, i) => (i >= from && i < to && pick(k) ? [i] : [])); return at.length ? [at[0]!, at.at(-1)! + 1] as const : undefined; };
      // 原件上靠右的那一截
      const right = markAt.get(start)?.right; const end = raw.trimEnd().length; const cut = right ? raw.lastIndexOf(right, end - right.length) : -1;
      if (right && cut > 0 && cut + right.length === end && raw.slice(0, cut).trim()) {
        const r = raw.slice(cut, end); const d = span((k) => !!k && DATE.has(k), cut, end); const m = d ? undefined : DATE_TAIL.exec(r);
        const [ds, de] = d ? [d[0] - cut, d[1] - cut] : m ? [m.index + m[0].indexOf(m[1]!), m.index + m[0].indexOf(m[1]!) + m[1]!.length] : [-1, -1];
        const theDate = ds >= 0 ? r.slice(ds, de).trim() : ''; const before = ds >= 0 ? r.slice(0, ds) : r; const after = ds >= 0 ? r.slice(de) : '';
        const thePlace = clean(before + '\u0000' + after);
        if (theDate && !date) { date = theDate; dateRow = row + 1; }
        const isPlace = !!span((k) => k === 'location', cut, end);
        if (thePlace && !place) { place = thePlace; placeRow = row + 1; loose = !isPlace && !!theDate ? clean(r) : ''; if (theDate && clean(before)) { placeFirst = true; const s = before.slice(before.indexOf(thePlace) + thePlace.length).trim(); if (s && FILLER.test(s)) rsep = s; } }
        // 上一行时间旁边的字不是地点（「20**（毕业年份）」），这一行靠右的才是：前面那截算回时间里，地点用这一行的，一个字都不丢
        else if (thePlace && loose && placeRow !== row + 1) { date = loose; loose = ''; place = thePlace; placeRow = row + 1; placeFirst = false; rsep = ''; }
        const o = head.fieldIds.map((id) => byId.get(id)).find((f) => !!f && ORG.has(f.key) && raw.slice(0, cut).includes(f.value.trim()));
        lefts.push({ text: clean(raw.slice(0, cut)), row: row + 1, ...(o ? { org: o.value.trim() } : {}) });
        return;
      }
      // 地点紧贴着别的字、中间没有空格和分隔符（「成都某某有限公司」「某某（重庆）科技」）：它是名称的一部分，不拆出来放右边
      const glued = (at: readonly [number, number]) => [raw[at[0] - 1], raw[at[1]]].some((ch) => !!ch && /[\p{L}\p{N}（）()【】\[\]]/u.test(ch));
      const d = span((k) => !!k && DATE.has(k)); const loc = span((k) => k === 'location'); const pl = loc && !glued(loc) ? loc : undefined;
      if (d && !date) { date = raw.slice(d[0], d[1]).trim(); dateRow = row + 1; }
      if (pl && !place) { place = raw.slice(pl[0], pl[1]).trim(); placeRow = row + 1; if (d && pl[1] <= d[0]) { placeFirst = true; const s = raw.slice(pl[1], d[0]).trim(); if (s && FILLER.test(s)) rsep = s; } }
      const left = [...raw].map((ch, i) => ((d && i >= d[0] && i < d[1]) || (pl && i >= pl[0] && i < pl[1]) ? '\u0000' : ch)).join('');
      const o = head.fieldIds.map((id) => byId.get(id)).find((f) => !!f && ORG.has(f.key) && raw.includes(f.value.trim()));
      lefts.push({ text: clean(left), row: row + 1, ...(o ? { org: o.value.trim() } : {}) });
    });
    // 识别时漏了起止时间：标题行末尾像时间的字照样放右边，免得算进职位、学位
    if (!date) for (const l of lefts) { const m = DATE_TAIL.exec(l.text); if (m) { date = m[1]!.trim(); dateRow = l.row; l.text = l.text.slice(0, m.index).replace(/[|｜,，;；/·•\s–—-]+$/u, '').trim(); break; } }
    let org = ''; let role = ''; let sep: string | undefined;
    // 只有时间、地点的那一行左边是空的，不算
    for (let i = lefts.length - 1; i >= 0; i--) if (!lefts[i]!.text) lefts.splice(i, 1);
    const withOrg = lefts.find((l) => l.org && l.text.startsWith(l.org));
    let orgRow = lefts[0]?.row ?? 1; let roleRow = orgRow;
    // 标题行占两行：名称那一行整行是第一格（名称后面跟着的字照原文留着），另一行是第二格
    if (lefts.length >= 2 && lefts.some((l) => l.org)) { const first = lefts.find((l) => l.org)!; org = first.text; orgRow = first.row; const others2 = lefts.filter((l) => l !== first); role = others2.map((l) => l.text).join(' '); roleRow = others2[0]!.row; }
    else if (withOrg) {
      org = withOrg.org!; orgRow = withOrg.row; const rest = withOrg.text.slice(org.length); const m = /^\s*([|｜,，/·–—-]{1,3})\s*/u.exec(rest);
      if (m) sep = m[1]; const more = lefts.filter((l) => l !== withOrg); role = [m ? rest.slice(m[0].length).trim() : rest.trim(), ...more.map((l) => l.text)].filter(Boolean).join(' ');
      roleRow = rest.trim() || !more.length ? withOrg.row : more[0]!.row;
    } else { [org = '', role = ''] = [lefts[0]?.text ?? '', lefts.slice(1).map((l) => l.text).join(' ')]; roleRow = lefts[1]?.row ?? orgRow; }
    const found = new Set([...on].map((id) => of(id)));
    const hasRole = [...found].some((key) => ROLE.has(key ?? ''));
    const { sep: _s, free: _f, layout: _l, ...rest } = head;
    const links = [...on].filter((id) => { const f = byId.get(id); return !!f && ownLink(f); });
    // 这一段自己的摆法：第二格和名称不在同一行就另起一行；时间、地点各在第几行
    // 印出来第一行是原文上面那一行（职位在上就是职位那一行），时间、地点跟着原文所在的那一行
    const split = !!role && roleRow !== orgRow; const top = Math.min(orgRow, roleRow); const rowOf = (r: number): 1 | 2 => (split && r > top ? 2 : 1);
    const layout: EntryLayout = { ...(split && roleRow < orgRow ? { first: 'role' as const } : {}), split, ...(date && split ? { date: rowOf(dateRow) } : {}), ...(place && split ? { place: rowOf(placeRow) } : {}), ...(placeFirst ? { placeFirst: true } : {}) };
    // 同一行上别的字段（绩点）照原文留着，填网申时靠 parts 拆出来
    const extra = [...others].filter((id) => ['gpa'].includes(byId.get(id)?.key ?? ''));
    const more = parts(extra);
    const line: ResumeLine & { kind: 'entry' } = { ...rest, org, role, date, ...(place ? { place } : {}), layout, fieldIds: [...head.fieldIds.filter((id) => found.has(byId.get(id)?.key)), ...links, ...extra],
      ...(links.length || Object.keys(more).length ? { parts: { ...rest.parts, ...more, ...(links.length ? { link: byId.get(links[0]!)!.value.trim() } : {}) } } : {}),
      ...(sep ? { sep } : {}), ...(rsep ? { rsep } : {}), ...(role && !hasRole ? { free: true as const } : {}) };
    if (!place) delete line.place;
    // 原件上加粗的几格：这一格的字整个落在原件某一段加粗的字里
    const bolds = rows.flatMap((n) => markAt.get(lines[n]!.start)?.bold ?? []);
    if (rows.some((n) => markAt.has(lines[n]!.start))) line.strong = (['org', 'role', 'date', 'place'] as const).filter((k) => { const v = (line[k] ?? '').trim(); return !!v && bolds.some((b) => b.includes(v)); });
    return line;
  };
  const parts = (ids: readonly string[]) => Object.fromEntries(ids.flatMap((id) => { const f = byId.get(id); return f && ['gpa', 'courses', 'link'].includes(f.key) ? [[f.key, f.value.trim()]] : []; }));
  // 经历描述里一行都没带列表符号的（圆点是画出来的），每行都画圆点，和 descriptionLines 一样
  const drawn = (ids: ReadonlySet<string>) => [...ids].some((id) => { const f = byId.get(id); return !!f && (f.key === 'description' || f.key === 'note') && !/^\s*[-•·*]\s/m.test(f.value); });
  const body = (l: (typeof lines)[number]): ResumeLine => {
    const ids = [...l.ids]; const raw = l.text.trim(); const text = raw.replace(MARKED, '').trim();
    const kinds = new Set(ids.map((id) => byId.get(id)!.section));
    if (kinds.size === 1 && kinds.has('award')) {
      const spots = ids.map((id) => spotOf(original, byId.get(id))).filter((x): x is Spot => !!x && x.start >= l.start && x.start < l.start + l.text.length).sort((a, b) => a.start - b.start);
      const label = labelBefore(original, spots[0]);
      if (label && spots.length) { const sep = spots[1] ? between(original, spots[0], spots[1]) : undefined; return { kind: 'text', text, fieldIds: ids, of: 'award', label, ...(sep ? { sep } : {}) }; }
    }
    const bullet = MARKED.test(l.text) || drawn(l.ids);
    const more = parts(ids); const mark = markAt.get(l.start);
    const bold = mark ? (mark.bold ?? []).filter((b) => text.includes(b)) : undefined;
    const right = rightCut(text, mark?.right) > 0 ? mark!.right : undefined;
    return { kind: bullet ? 'bullet' : 'text', text, fieldIds: ids, ...(bold ? { bold } : {}), ...(right ? { right } : {}), ...(raw !== text && bullet ? { raw } : {}), ...(Object.keys(more).length ? { parts: more } : {}), ...(ids.length ? {} : { free: true as const }) };
  };
  // 名字和联系方式：第一个段标题前面盖住姓名、电话、邮箱、链接的行；其余写在前面的内容放进一段不印标题的
  const first = lines.findIndex((l) => isTitle(l));
  if (first < 0) return null;
  const top = lines.slice(0, first);
  // 姓名也照原文：资料里后来改了姓名，简历上还是原文那一行（ADR 0012：资料改了不进简历）
  const named = ownEntries(now.fields, 'basic', lang).flatMap((e) => e.fields).find((f) => f.key === 'name');
  const spot = spotOf(original, named); const quote = named?.quote?.trim();
  let name = spot ? original.slice(spot.start, spot.end) : quote && lines.some((l) => l.text.trim() === quote) ? quote : named?.value.trim() ?? '';
  const contact: string[] = []; const intro: ResumeLine[] = [];
  // 资料里没有姓名：第一行短的就当姓名
  if (!name && top[0] && !top[0].ids.size && [...top[0].text.trim()].length <= 20) name = top.shift()!.text.trim();
  for (const l of top) {
    const kinds = new Set([...l.ids].map((id) => byId.get(id)!.section));
    const rest = name ? l.text.replace(name, '') : l.text;
    if (!kinds.size || [...kinds].every((k) => k === 'basic' || k === 'link')) contact.push(...rest.split(/\s*[|｜]\s*|\s{2,}|\t/u).map((x) => x.trim()).filter((x) => x && !FILLER.test(x)));
    else intro.push(body(l));
  }
  const sections: ResumeSection[] = [];
  const kindOf = (items: readonly ResumeLine[]): FieldSection => {
    // 每行投一票（一行盖住几格也只算一次），一样多的取先出现的
    const count = new Map<FieldSection, number>();
    for (const x of items) for (const s of new Set(x.fieldIds.map((id) => byId.get(id)?.section))) if (s && s !== 'basic') count.set(s, (count.get(s) ?? 0) + 1);
    return [...count].reduce<[FieldSection, number] | undefined>((best, x) => (!best || x[1] > best[1] ? x : best), undefined)?.[0] ?? 'skill';
  };
  if (intro.length) sections.push({ key: 's0', section: kindOf(intro), title: '', items: intro });
  for (let n = first; n < lines.length; n++) {
    const l = lines[n]!;
    if (isTitle(l)) { sections.push({ key: `s${sections.length}`, section: 'skill', title: l.text.trim().replace(/\s*[:：]$/, ''), items: [] }); continue; }
    const items = sections.at(-1)!.items; const head = headAt.get(n);
    if (head) {
      const rows = [n]; while (rows.length < 3 && used.has(rows.at(-1)! + 1) && !headAt.has(rows.at(-1)! + 1)) rows.push(rows.at(-1)! + 1);
      items.push(headOf(head, rows));
      continue;
    }
    if (used.has(n)) continue;
    items.push(body(l));
  }
  for (const s of sections) s.section = kindOf(s.items);
  return { lang, name, contact, sections: sections.filter((s) => s.items.length) };
}

/** 这种语言的简历：导入过原文的照原文排（layoutResume），没有的由条目拼（composeResume） */
export const resumeOf = (profile: Profile, lang: Lang): ComposedResume => layoutResume(profile, lang) ?? composeResume(profile, lang);
