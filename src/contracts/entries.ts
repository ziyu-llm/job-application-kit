// 「我的资料」里的条目（v0.3 任务单 15，ADR 0010）：旧数据读成条目、手动加一条、给旧界面和自动填写用的旧样子。
// 条目就是 profile.fields 里 section + index 相同的几个字段。
import type { Lang } from './common';
import { isSharedField, type FieldSection, type FormInfo, type FormInfoKey, type Profile, type ProfileField } from './profile';

// ---------- 链接 ----------

export type LinkKind = 'github' | 'linkedin' | 'website' | 'other';
/** 没写名称时，这些网站不能当成「个人网站」填进表里 */
const PLATFORMS = /(^|[./])(kaggle|scholar\.google|leetcode|zhihu|csdn|xiaohongshu|xhslink|weibo|twitter|x|medium|juejin|bilibili|huggingface|orcid|gitee|gitlab|behance|dribbble|youtube|douyin|facebook|instagram)\.(com|cn|net|co|org|tv)\b/i;
const WEBSITE_NAME = /网站|主页|博客|作品集|website|portfolio|home ?page|blog/i;

/** 这条链接是什么。写了名称看名称，没写看网址 */
export function linkKind(name: string, url: string): LinkKind {
  if (name.trim()) return /github/i.test(name) ? 'github' : /linkedin|领英/i.test(name) ? 'linkedin' : WEBSITE_NAME.test(name) ? 'website' : 'other';
  if (/linkedin/i.test(url)) return 'linkedin';
  if (/github(?!\.io)/i.test(url)) return 'github';
  return PLATFORMS.test(url) ? 'other' : 'website';
}
export const LINK_NAMES: Record<Exclude<LinkKind, 'other'>, string> = { github: 'GitHub', linkedin: 'LinkedIn', website: '个人网站' };
/** 比较两个网址是不是同一个 */
export const bareUrl = (url: string) => url.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');

// ---------- 条目 ----------

export interface Entry { section: FieldSection; index: number; fields: ProfileField[] }
const valueOf = (entry: Entry | undefined, key: string) => entry?.fields.find((f) => f.key === key)?.value.trim() ?? '';
/** 这种语言看得到的条目（中英共用的也算），按顺序 */
export function entriesIn(fields: readonly ProfileField[], section: FieldSection, lang?: Lang): Entry[] {
  const groups = new Map<number, ProfileField[]>();
  for (const f of fields) {
    if (f.section !== section || (lang && f.lang !== lang && f.lang !== 'shared')) continue;
    groups.set(f.index, [...(groups.get(f.index) ?? []), f]);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([index, list]) => ({ section, index, fields: list }));
}
const nextIndex = (fields: readonly ProfileField[], section: FieldSection, lang: ProfileField['lang']) =>
  Math.max(-1, ...fields.filter((f) => f.section === section && (f.lang === lang || f.lang === 'shared' || lang === 'shared')).map((f) => f.index)) + 1;

export const newTag = () => crypto.randomUUID().slice(0, 8);
/** 用户手动加一条。放在这一类最后；entry 是这一条自己的编号，两个页面同时各加一条也分得开 */
export function addEntry(profile: Profile, section: FieldSection, lang: Lang, values: Record<string, string>): Profile {
  const now = normalizeProfile(profile); const entry = newTag();
  const index = nextIndex(now.fields, section, lang);
  const added = Object.entries(values).filter(([, value]) => value.trim()).map(([key, value]): ProfileField => {
    const own = isSharedField(section, key) ? 'shared' : lang;
    return { id: `${own}.${section}.${entry}.${key}`, section, index, key, value, lang: own, quote: '', userEdited: true, entry };
  });
  return { ...now, fields: separateEntries([...now.fields, ...added]) };
}

const idsOf = (list: readonly ProfileField[]) => new Set(list.map((f) => f.id));
/**
 * 往一条里填几格：有的换掉，没有的加上；值是空的就去掉那一格。patch 里可以带 quote（来自简历的）。
 * 项目链接中英共用、按位置认主人：没有自己编号的中文项目和英文项目排在同一个位置时，新链接会算到两边头上，所以先给这一条自己的编号。
 */
export function putFields(all: readonly ProfileField[], entry: Entry, lang: Lang, patch: readonly Pick<ProfileField, 'key' | 'value' | 'quote'>[], byUser: boolean): ProfileField[] {
  const { section, index } = entry; const mine = idsOf(entry.fields);
  let tag = entry.fields.find((f) => f.entry)?.entry; let fields = [...all];
  const adds = patch.filter(({ key, value }) => value.trim() && !entry.fields.some((f) => f.key === key));
  const shared = section !== 'link' && section !== 'basic' && adds.some(({ key }) => isSharedField(section, key));
  if (shared && !tag && all.some((f) => f.section === section && f.index === index && !mine.has(f.id))) {
    tag = newTag(); fields = fields.map((f) => (mine.has(f.id) ? { ...f, entry: tag } : f));
  }
  for (const { key, value, quote } of patch) {
    const there = entry.fields.find((f) => f.key === key);
    if (there && !value.trim()) fields = fields.filter((f) => f.id !== there.id);
    else if (there) fields = fields.map((f) => { if (f.id !== there.id) return f; const { userEdited: _, ...rest } = f; return byUser ? { ...rest, value, userEdited: true } : { ...rest, value, quote }; });
    else if (value.trim()) {
      const own = isSharedField(section, key) ? 'shared' : lang;
      fields.push({ id: `${own}.${section}.${tag ?? index}.${key}`, section, index, key, value, lang: own, quote: byUser ? '' : quote, ...(byUser ? { userEdited: true } : {}), ...(tag ? { entry: tag } : {}) });
    }
  }
  return separateEntries(fields);
}

/** 用户在弹窗里改完一条。只改 values 里有的几格；这一条已经在别处删掉了，就当新加的 */
export function saveEntry(profile: Profile, entry: Entry, lang: Lang, values: Record<string, string>): Profile {
  const now = normalizeProfile(profile); const ids = idsOf(entry.fields);
  const live = entriesIn(now.fields, entry.section).map((e) => ({ ...e, fields: e.fields.filter((f) => ids.has(f.id) || (f.entry && entry.fields.some((x) => x.entry === f.entry))) })).find((e) => e.fields.length);
  if (!live) return addEntry(now, entry.section, lang, { ...Object.fromEntries(entry.fields.map((f) => [f.key, f.value])), ...values });
  return { ...now, fields: putFields(now.fields, live, lang, Object.entries(values).map(([key, value]) => ({ key, value, quote: '' })), true) };
}
/** 删掉一条时要一起去掉的字段。两种语言共用的项目链接，另一种语言还在用就留着 */
export function entryToRemove(profile: Profile, entry: Entry, lang: Lang): ProfileField[] {
  const ids = idsOf(entry.fields);
  const others = profile.fields.some((f) => f.section === entry.section && f.index === entry.index && !ids.has(f.id) && f.lang !== lang && f.lang !== 'shared');
  return entry.fields.filter((f) => f.section === 'link' || f.lang === lang || f.entry || !others);
}
/** 撤销删除：放回原来的位置。已经在的不重复放 */
export function putBackFields(profile: Profile, removed: readonly ProfileField[]): Profile {
  const now = normalizeProfile(profile); const there = idsOf(now.fields);
  return { ...now, fields: separateEntries([...now.fields, ...removed.filter((f) => !there.has(f.id))]) };
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
/** 「2025.09」「2025 年 9 月」「Sep 2025」→ 202509；认不出来是 0 */
export function monthNumber(text: string): number {
  const year = /(?:19|20)\d{2}/.exec(text); if (!year) return 0;
  const name = MONTHS.findIndex((m) => new RegExp(`\\b${m}`, 'i').test(text)) + 1;
  return Number(year[0]) * 100 + (name || Number(/^\D{1,3}(\d{1,2})(?!\d)/.exec(text.slice(year.index + 4))?.[1] ?? 0));
}
/** 「2025.7」和「2025.07」是同一个时间 */
export const sameTime = (a: string, b: string) => sameWords(a, b) || (monthNumber(a) % 100 > 0 && monthNumber(a) === monthNumber(b));
/**
 * 经历的显示顺序：简历里原来的先后不动；后来加的（有自己编号的）按开始时间插进去，新的在前；没写时间的，手动加的放最后，简历里来的跟在它前一条后面。
 */
export function inOrder(entries: readonly Entry[]): Entry[] {
  const out = entries.filter((e) => !e.fields.some((f) => f.entry)); let before: Entry | undefined;
  for (const entry of entries) {
    if (!out.includes(entry)) {
      const start = monthNumber(valueOf(entry, 'start'));
      const at = start ? out.findIndex((e) => { const other = monthNumber(valueOf(e, 'start')); return other > 0 && other < start; }) : !entry.fields.some((f) => f.quote) ? -1 : before ? out.indexOf(before) + 1 : 0;
      out.splice(at < 0 ? out.length : at, 0, entry);
    }
    before = entry;
  }
  return out;
}

/** 同一条手动条目的字段。项目链接中英共用，但只属于加它的那一条 */
const sameEntry = (a: ProfileField, b: ProfileField) => !!a.entry && a.entry === b.entry && a.section === b.section;
/** 这个字段算哪种语言的：手动条目里共用的那几格，跟着它那一条 */
export const ownerLang = (fields: readonly ProfileField[], f: ProfileField): ProfileField['lang'] =>
  (f.lang === 'shared' ? fields.find((x) => sameEntry(x, f) && x.lang !== 'shared')?.lang : undefined) ?? f.lang;

/**
 * 手动加的一条和别的条目排到同一个位置时，往后挪，不能混成一条：两个页面各加一条，或者识别出来的占了它的位置。
 * 带着共用格（项目链接）的，连另一种语言的位置也不能占，不然链接会算到那一条头上。
 */
export function separateEntries(fields: readonly ProfileField[]): ProfileField[] {
  let out = [...fields]; const done = new Set<string>();
  for (const { section, entry } of fields) {
    if (!entry || done.has(`${section}.${entry}`)) continue;
    done.add(`${section}.${entry}`);
    const mine = out.filter((f) => f.section === section && f.entry === entry);
    const lang = mine.some((f) => f.lang === 'shared') ? 'shared' : mine[0]!.lang;
    const others = out.filter((f) => f.section === section && f.entry !== entry);
    const clash = others.some((f) => f.index === mine[0]!.index && (!f.entry || done.has(`${section}.${f.entry}`)) && (lang === 'shared' || f.lang === lang || f.lang === 'shared'));
    if (!clash) continue;
    const index = nextIndex(others, section, lang);
    out = out.map((f) => (f.section === section && f.entry === entry ? { ...f, index } : f));
  }
  return out;
}

// ---------- 旧数据读成条目 ----------

const FORM_LANGUAGE = { language: 'name', languageLevel: 'level', languageScores: 'score' } as const;
/** 2026-12-16 起读成「语言」「链接」条目的几项网申常用资料 */
export const MOVED_FORM_KEYS = ['language', 'languageLevel', 'languageScores', 'linkedin'] as const satisfies readonly FormInfoKey[];
const isOldLink = (f: ProfileField) => f.section === 'basic' && (f.key === 'github' || f.key === 'website');

/**
 * 旧的 GitHub、个人网站（原来在基本信息里）、LinkedIn、外语（原来在网申常用资料里）读成条目。存着的不改（ADR 0005），用户下次保存时才按新样子存。
 * 没有旧的就原样返回。外语放进中文资料：原来那几项是给中文网申填的。
 */
export function normalizeProfile(profile: Profile): Profile {
  const info = profile.formInfo;
  const oldLinks = profile.fields.filter(isOldLink);
  if (!oldLinks.length && !MOVED_FORM_KEYS.some((key) => info?.[key] !== undefined)) return profile;
  const fields = profile.fields.filter((f) => !isOldLink(f));
  const addLink = (kind: Exclude<LinkKind, 'other'>, value: string, from?: ProfileField) => {
    if (!value.trim() || entriesIn(fields, 'link').some((e) => bareUrl(valueOf(e, 'url')) === bareUrl(value))) return;
    const index = nextIndex(fields, 'link', 'shared'); const at = { section: 'link', index, lang: 'shared' } as const;
    if (linkKind('', value) !== kind) fields.push({ ...at, id: `shared.link.${index}.name`, key: 'name', value: LINK_NAMES[kind], quote: '', ...(from ? {} : { userEdited: true }) });
    const edited = !from || from.userEdited;
    fields.push({ ...at, id: `shared.link.${index}.url`, key: 'url', value, quote: from?.quote ?? '', ...(edited ? { userEdited: true } : {}) });
  };
  for (const key of ['github', 'website'] as const) for (const f of oldLinks) if (f.key === key) addLink(key, f.value, f);
  addLink('linkedin', info?.linkedin ?? '');
  const language = (Object.keys(FORM_LANGUAGE) as (keyof typeof FORM_LANGUAGE)[]).filter((key) => info?.[key]?.trim());
  const there = entriesIn(fields, 'language').some((e) => language.every((key) => valueOf(e, FORM_LANGUAGE[key]) === info![key]!.trim()));
  if (language.length && !there) {
    const index = nextIndex(fields, 'language', 'zh');
    for (const key of language) fields.push({ id: `zh.language.${index}.${FORM_LANGUAGE[key]}`, section: 'language', index, key: FORM_LANGUAGE[key], value: info![key]!, lang: 'zh', quote: '', userEdited: true });
  }
  if (!info) return { ...profile, fields };
  const formInfo: FormInfo = { ...info };
  for (const key of MOVED_FORM_KEYS) delete formInfo[key];
  return { ...profile, fields, formInfo };
}

// ---------- 旧样子：自动填写、现在的界面按原来的几项取 ----------

const MOTHER_TONGUE = /^(中文|汉语|普通话|国语|粤语|chinese|mandarin|cantonese)/i;
/** 网申表问的「外语」：这种语言资料里的第一门外语，没有就用另一种语言资料里的 */
function foreignLanguage(fields: readonly ProfileField[], lang: Lang): { entry: Entry; lang: Lang } | undefined {
  for (const own of [lang, lang === 'zh' ? 'en' : 'zh'] as const) {
    const entry = entriesIn(fields, 'language', own).find((e) => !MOTHER_TONGUE.test(valueOf(e, 'name')));
    if (entry) return { entry, lang: own };
  }
}
const kindOf = (e: Entry) => linkKind(valueOf(e, 'name'), valueOf(e, 'url'));
/** 有好几个同类的，先用用户自己填的 */
function linkOf(fields: readonly ProfileField[], kind: LinkKind): Entry | undefined {
  const all = entriesIn(fields, 'link').filter((e) => kindOf(e) === kind);
  return all.find((e) => e.fields.some((f) => f.key === 'url' && f.userEdited)) ?? all[0];
}
const LEGACY_LINKS = { 'basic.github': 'github', 'basic.website': 'website', 'form.linkedin': 'linkedin' } as const;

/** 把条目里的链接、外语放回原来的几项，给自动填写这些按原来几项取的地方用，不能存 */
export function legacyView(profile: Profile, lang: Lang = 'zh'): Profile {
  const now = normalizeProfile(profile);
  const fields = [...now.fields]; const formInfo: FormInfo = { ...now.formInfo };
  for (const [target, kind] of Object.entries(LEGACY_LINKS)) {
    const url = linkOf(now.fields, kind)?.fields.find((f) => f.key === 'url');
    if (!url) continue;
    const [where, key] = target.split('.') as ['basic' | 'form', string];
    if (where === 'form') formInfo.linkedin = url.value;
    else fields.push({ ...url, id: `shared.basic.0.${key}`, section: 'basic', index: 0, key });
  }
  const language = foreignLanguage(now.fields, lang)?.entry;
  for (const [key, own] of Object.entries(FORM_LANGUAGE) as [keyof typeof FORM_LANGUAGE, string][]) {
    const value = language?.fields.find((f) => f.key === own)?.value;
    if (value !== undefined) formInfo[key] = value;
  }
  return { ...now, fields, formInfo };
}

// ---------- 手动加的、和简历里是同一条的 ----------

/** 只差标点、空格、大小写的算一样 */
export const sameWords = (a: string, b: string) => letters(a) === letters(b);
const letters = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '');

/** 整条都是用户自己加的（没有一格来自简历）。外语是在「网申常用资料」里填的，有一格是自己填的就整条留。基本信息不算：那几格各归各 */
const isManual = (list: readonly ProfileField[]) => list[0]!.section !== 'basic'
  && (list[0]!.section === 'language' ? list.some((f) => !f.quote || f.userEdited) : list.every((f) => !f.quote) && list.some((f) => f.lang !== 'shared' || f.section === 'link'));
/** 这些字段里手动加的整条，连同 also 里点名要留的链接 */
export function manualFields(fields: readonly ProfileField[], also: readonly ProfileField[] = []): ProfileField[] {
  const groups = new Map<string, ProfileField[]>();
  for (const f of fields) { const at = f.entry ? `${f.section}/${f.entry}` : `${f.lang}.${f.section}.${f.index}`; groups.set(at, [...(groups.get(at) ?? []), f]); }
  return [...groups.values()].filter((list) => isManual(list) || (list[0]!.section === 'link' && list.some((f) => also.some((x) => x.id === f.id)))).flat();
}
/** 怎么认同一条：名称，加上开始时间；有一边没写时间就再看职位、学历 */
const SAME_BY: Partial<Record<FieldSection, [name: string, detail: string]>> = { education: ['school', 'degree'], experience: ['company', 'title'], project: ['name', 'role'], award: ['award', 'date'] };
/** GitHub 个人主页（不是某个仓库） */
const isHome = (url: string) => bareUrl(url).split('/').length <= 2;
/** 资料里的 mine 和简历里识别出来的 found 是不是同一条 */
export function isSameEntry(mine: Entry, found: Entry): boolean {
  const both = (key: string): [string, string] => [valueOf(mine, key), valueOf(found, key)];
  const agree = ([a, b]: [string, string]) => !a || !b || sameWords(a, b);
  if (mine.section === 'intro' || mine.section === 'skill') return true;
  if (mine.section === 'link') {
    const [a, b] = both('url'); const from = mine.fields.find((f) => f.key === 'url')?.quote ?? '';
    // 改过的链接，简历里还是改之前的那个；领英和 GitHub 主页一个人只有一个
    if (bareUrl(a) === bareUrl(b) || (from && from.includes(b))) return true;
    const kind = kindOf(mine);
    return kind === kindOf(found) && (kind === 'linkedin' || (kind === 'github' && isHome(a) && isHome(b)));
  }
  if (mine.section === 'language') return valueOf(mine, 'name') ? agree(both('name')) : !MOTHER_TONGUE.test(valueOf(found, 'name'));
  const [name, detail] = SAME_BY[mine.section]!; const [a, b] = both(name); const start = both('start');
  return sameWords(a, b) && (start[0] && start[1] ? sameTime(...start) : agree(both(detail)));
}
// ---------- 有没有可用的简历 ----------

/** 只有语言、链接、姓名不算写了简历 */
const CONTENT: ReadonlySet<FieldSection> = new Set<FieldSection>(['intro', 'education', 'experience', 'project', 'skill', 'award']);
export const hasEntries = (profile: Pick<Profile, 'fields'>, lang: Lang): boolean => profile.fields.some((f) => f.lang === lang && CONTENT.has(f.section) && !!f.value.trim());
/** 这种语言有没有简历可用：导入过，或者手动填过经历 */
export const hasResume = (profile: Pick<Profile, 'fields' | 'resumes'>, lang: Lang): boolean => !!profile.resumes[lang] || hasEntries(profile, lang);

/** 导入的简历还没识别出内容（识别失败，或者还没识别）。用户自己加的条目不算 */
export const notRecognized = (profile: Pick<Profile, 'fields' | 'resumes'>, lang: Lang): boolean =>
  !!profile.resumes[lang] && profile.resumes[lang].unrecognized === undefined && !profile.fields.some((f) => f.lang === lang && !!f.quote);
