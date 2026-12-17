// 用「我的资料」的条目拼成一份简历（v0.3 任务单 15，ADR 0010）。发给模型的、改简历页上的、以后排 PDF 的都用这一份，别处不另写拼法。
import type { Lang } from './common';
import { entriesIn, hasEntries, inOrder, notRecognized, legacyView, normalizeProfile, type Entry } from './entries';
import type { TailoringResult } from './job';
import { FORM_INFO_KEYS, formInfoFieldId, type FieldSection, type Profile, type ProfileField } from './profile';
import { sourceId, type Source } from './source';
import { descriptionLines, foldText, valueSpans } from './tailor-map';

// ---------- 拼简历 ----------

/** 简历上的一行。entry 是经历的标题行；bullet 带圆点；text 是普通一行。fieldIds 说明这一行用了哪几个字段 */
export type ResumeLine = { fieldIds: string[]; /** 几格拼成一行时，拼的时候各格是什么。照定稿填网申时靠它拆回去 */ parts?: Record<string, string> } & (
  | { kind: 'entry'; org: string; role: string; date: string }
  | { kind: 'bullet' | 'text'; text: string; /** 行首带着用户自己打的「- 」等符号时，原样的那一行 */ raw?: string }
);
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
const dates = (entry: Entry) => [text(entry, 'start'), text(entry, 'end')].filter(Boolean).join(' – ');

/** 一段多行文字：一行一条，哪几行画圆点照 descriptionLines */
function block(entry: Entry, key: string): ResumeLine[] {
  const f = field(entry, key);
  if (!f) return [];
  return descriptionLines(f.value).map(({ start, end, bullet }) => {
    const raw = f.value.slice(f.value.lastIndexOf('\n', start - 1) + 1, end).trim(); const body = f.value.slice(start, end).trim();
    return { kind: bullet ? 'bullet' : 'text', text: body, fieldIds: [f.id], ...(raw !== body ? { raw } : {}) };
  });
}
const plain = (entry: Entry, key: string): ResumeLine[] => {
  const f = field(entry, key);
  return f ? f.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => ({ kind: 'text', text: line, fieldIds: [f.id] })) : [];
};

export function composeResume(profile: Profile, lang: Lang): ComposedResume {
  const { fields } = normalizeProfile(profile); const zh = lang === 'zh';
  // 中英共用的那几格（项目链接）按位置跟着这种语言的条目走；只有共用格、没有这种语言内容的位置不印
  const list = (section: FieldSection) => ownEntries(fields, section, lang);
  const basic: Entry = { section: 'basic', index: 0, fields: list('basic').flatMap((e) => e.fields) };
  const items: Record<keyof typeof TITLES, ResumeLine[]> = {
    intro: list('intro').flatMap((e) => plain(e, 'summary')),
    education: list('education').flatMap((e) => {
      const role = zh ? [text(e, 'major'), text(e, 'degree')].filter(Boolean).join(' ') : [text(e, 'degree'), text(e, 'major')].filter(Boolean).join(' in ');
      const more = [text(e, 'gpa') && `GPA ${text(e, 'gpa')}`, text(e, 'courses') && `${zh ? '主修课程：' : 'Courses: '}${text(e, 'courses').replace(/\s*\n\s*/g, ' ')}`].filter(Boolean).join(' | ');
      return [{ kind: 'entry', org: text(e, 'school'), role, date: dates(e), fieldIds: ids(e, ['school', 'major', 'degree', 'start', 'end']), parts: parts(e, ['major', 'degree', 'start', 'end']) },
        ...(more ? [{ kind: 'text', text: more, fieldIds: ids(e, ['gpa', 'courses']), parts: parts(e, ['gpa', 'courses']) } as const] : []), ...block(e, 'note')];
    }),
    experience: list('experience').flatMap((e) => [
      { kind: 'entry', org: text(e, 'company'), role: text(e, 'title'), date: dates(e), fieldIds: ids(e, ['company', 'title', 'start', 'end']), parts: parts(e, ['start', 'end']) }, ...block(e, 'description')]),
    project: list('project').flatMap((e) => {
      const role = text(e, 'role');
      return [{ kind: 'entry', org: text(e, 'name'), role: role && zh ? `（${role}）` : role, date: dates(e), fieldIds: ids(e, ['name', 'role', 'start', 'end']), parts: parts(e, ['start', 'end']) },
        ...(text(e, 'link') ? [{ kind: 'text', text: text(e, 'link'), fieldIds: ids(e, ['link']), parts: parts(e, ['link']) } as const] : []), ...block(e, 'description')];
    }),
    skill: list('skill').flatMap((e) => plain(e, 'skills')),
    award: list('award').map((e) => ({ kind: 'text', text: [text(e, 'award'), text(e, 'issuer'), text(e, 'date')].filter(Boolean).join(zh ? '，' : ', '), fieldIds: ids(e, ['award', 'issuer', 'date']), parts: parts(e, ['issuer', 'date']) })),
    language: list('language').map((e) => {
      const name = text(e, 'name'); const more = [text(e, 'level'), text(e, 'score')].filter(Boolean).join(zh ? '，' : ', ');
      return { kind: 'text', text: [name, more].filter(Boolean).join(zh ? '：' : ': '), fieldIds: ids(e, ['name', 'level', 'score']) };
    }),
  };
  return {
    lang,
    name: text(basic, 'name'),
    contact: [text(basic, 'phone') && `${zh ? '电话：' : 'Phone: '}${text(basic, 'phone')}`, text(basic, 'email') && `${zh ? '邮箱：' : 'Email: '}${text(basic, 'email')}`,
      text(basic, 'city'), ...list('link').map((e) => text(e, 'url').replace(/^https?:\/\//i, ''))].filter(Boolean),
    sections: sectionOrder(profile, lang).filter((section) => items[section].length).map((section) => ({ section, title: TITLES[section][lang], items: items[section] })),
  };
}

/** 一行写成文字。经历里用户自己打的「- 」留着，这样改动的原句在字段里也逐字找得到 */
const lineText = (line: ResumeLine): string => (line.kind === 'entry' ? [line.org, line.role, line.date].filter(Boolean).join(' ') : line.raw ?? line.text);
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
export function unrecognizedLines(whole: string, fields: readonly Pick<ProfileField, 'value' | 'quote'>[]): string[] {
  const folded = foldText(whole); const covered = new Uint8Array(whole.length);
  for (const f of fields) {
    // 名称这类网页上没写、读旧数据时补的，在原文里找不到，自然不算
    const spans = valueSpans(folded.s, foldText(f.quote).s, foldText(f.value).s);
    for (const [s, e] of spans) for (let i = s; i < e; i++) covered[folded.at[i]!] = 1;
  }
  const out: string[] = [];
  for (const match of whole.matchAll(/[^\r\n]+/g)) {
    const line = match[0].trim();
    if (!line || !/[\p{L}\p{N}]/u.test(line) || SECTION_TITLE.test(line.normalize('NFKC'))) continue;
    // 盖住的换成分隔符，剩下的一小段一小段看
    let left = ''; let any = false;
    for (let i = 0; i < match[0].length; i++) { const on = covered[match.index + i] === 1; any ||= on; left += on ? '\u0000' : match[0][i]!; }
    const pieces = left.normalize('NFKC').split(/[\u0000|｜·•,，;；:：()[\]【】/\t]+/u).map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%+#]+$/gu, '')).filter((p) => /[\p{L}\p{N}]/u.test(p));
    // 「编程语言：Python、SQL」只取了冒号后面的，前面那个叫法不算漏
    const named = (p: string) => new RegExp(`${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]\\s*\u0000`, 'u').test(left.normalize('NFKC')) && [...p].length <= 20;
    if (!any || pieces.some((p) => !LABEL.test(p) && !named(p))) out.push(line);
  }
  return out;
}
