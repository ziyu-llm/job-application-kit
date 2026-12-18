// 定稿用到填网申（v0.3 任务单 19）：这个岗位有定稿时，经历、每一句、技能、获奖照定稿填，和附件一致；
// 姓名、电话、邮箱、网申常用资料始终取「我的资料」最新的。没有定稿就全照「我的资料」。
import type { Lang } from './common';
import { legacyView, normalizeProfile } from './entries';
import type { Job } from './job';
import { finalOf, paperBasis, printable, type FinalResume } from './paper';
import type { FieldSection, Profile, ProfileField } from './profile';
import { spaced, type ResumeLine } from './resume-doc';
import { PLACEHOLDER_PATTERN } from './source';

type JobFinal = Pick<Job, 'finalResume' | 'resumeFile'>;
/** 这几类照定稿。外语是按「网申常用资料」那几项填的，不算 */
const FROM_FINAL: readonly FieldSection[] = ['intro', 'education', 'experience', 'project', 'skill', 'award'];

/** 这个岗位的网申用哪种语言的资料：定稿是哪种就用哪种，附件和表格才对得上 */
export const applyLang = (job: Pick<Job, 'lang' | 'tailoring'> & JobFinal): Lang => finalOf(job)?.doc.lang ?? job.tailoring?.lang ?? job.lang;

/** 填网申时用的资料，给自动填写按原来几项取的地方用，不能存 */
export function profileForFill(saved: Profile, lang: Lang, job?: JobFinal): Profile {
  const view = legacyView(saved, lang); const final = job && finalOf(job);
  if (!final || final.doc.lang !== lang) return view;
  return { ...view, fields: [...view.fields.filter((f) => !FROM_FINAL.includes(f.section)), ...finalFields(final, normalizeProfile(saved).fields)] };
}

type Values = Record<string, string | undefined>;
/** 两格用 by 拼成的一段拆回两格。was 是拼的时候各是什么：有一格没动过、又正好在拼接的地方断开才拆，不然那两格都留空 */
function splitPair(text: string, first: string, second: string, by: string, was: Values): Values {
  const a = was[first]; const b = was[second];
  if (!text) return {};
  if (text === a) return { [first]: a };
  if (text === b) return { [second]: b };
  // 资料里本来只有一格：改过以后可能两格都写了，分不清
  if (!a || !b) return {};
  if (text.endsWith(by + b)) return { [first]: text.slice(0, -(by + b).length).trim(), [second]: b };
  if (text.startsWith(a + by)) return { [first]: a, [second]: text.slice((a + by).length).trim() };
  return {};
}
/** 一个时间：2024、2024.09、2024年9月、Sep 2024，和「月/年」写法的 09/2024 */
const ONE_DATE = /^(?:\d{4}(?:[./-]\d{1,2}|年(?:\d{1,2}月?)?)?|\d{1,2}[./]\d{4}|[a-z]{3,9}\.?,? \d{4})$/i;
function splitDates(text: string, was: Values): Values {
  const ongoing = /^(.+?)\s*(?:[–—~～-]|to|到|至)?\s*(至今|现在|present|now|current)$/i.exec(text);
  if (ongoing) return { start: ongoing[1]!.trim(), end: ongoing[2] };
  for (const by of [/\s*[–—~～]\s*/, /\s+(?:-|to|至|到)\s+/i, /至|到/]) {
    const pair = text.split(by); if (pair.length === 2 && pair[0] && pair[1]) return { start: pair[0].trim(), end: pair[1].trim() };
  }
  // 中间的「-」没有空格：两边都像年月的那一处才算
  const dashes = [...text].flatMap((c, n) => (c === '-' && ONE_DATE.test(text.slice(0, n).trim()) && ONE_DATE.test(text.slice(n + 1).trim()) ? [n] : []));
  if (dashes.length === 1) return { start: text.slice(0, dashes[0]).trim(), end: text.slice(dashes[0]! + 1).trim() };
  if (!text) return {};
  // 只剩一个时间：本来就只有一个的照旧；本来有两个的，和哪个一样算哪个
  if (was.start && was.end) return text === was.start ? { start: text } : text === was.end ? { end: text } : {};
  return was.start ? { start: text } : was.end ? { end: text } : {};
}
/** 「2026 年优秀助教，某大学，2026.06」：末尾的时间、颁发单位没动过就拆出来，其余整句算名称 */
function splitAward(text: string, was: Values): Values {
  const out: Values = {}; let rest = text;
  for (const key of ['date', 'issuer'] as const) {
    const tail = was[key]; const before = tail && rest.endsWith(tail) ? rest.slice(0, -tail.length) : '';
    if (/[，,]\s*$/.test(before)) { out[key] = tail; rest = before.replace(/[，,]\s*$/, ''); }
  }
  return { ...out, award: rest };
}
const LINK = /^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:[/?#]\S*)?$/i;
/** 标题行里的网址（「项目名（GitHub: https://…）」），到空格或括号为止 */
const LINK_IN = /(?:https?:\/\/|www\.)[^\s（）()，,]+/i;
/** 手写的那行要以分数或等级开头才算，「GPA 排名 3/120」不算 */
const GPA = /^GPA\s*[:：]?\s*(.+?)(?=\s*[|｜]|$)/i; const GPA_TAIL = /[\s,，;；|｜]*(?:GPA|绩点|平均绩点)\s*[:：]?\s*(\S+?)\s*$/i; const SCORE = /^(?:\d|[A-F][+-]?(?![a-z]))/i;
/** 课程那一行：叫法照原文（「相关课程：」「Relevant Coursework:」），所以从课程那格来的，冒号前面是什么都算；自己在纸上加的只认常见叫法 */
const COURSES = /(?:^|[|｜]\s*)(?!GPA)[^|｜:：]{1,20}?\s*[:：]\s*(.+)$/i; const COURSES_NAMED = /(?:^|[|｜]\s*)(?:主修课程|相关课程|核心课程|课程|(?:relevant |core )?course(?:work|s))\s*[:：]\s*(.+)$/i;

/** 一段经历：标题行，和它下面的几行 */
function entryValues(section: FieldSection, head: ResumeLine & { kind: 'entry' }, lines: readonly Exclude<ResumeLine, { kind: 'entry' }>[], was: Values, zh: boolean): Values {
  const out: Values = { ...splitDates(head.date, was), ...(head.place && section !== 'project' ? { location: head.place } : {}) }; const rest: string[] = [];
  // 绩点照原文写在学位那一行（「M.S. in …, GPA:3.71」，任务单 21）：拆出来，剩下的才是专业、学位
  let role = head.role;
  if (section === 'education') { const m = GPA_TAIL.exec(role); if (m && (m[1] === was.gpa || SCORE.test(m[1]!))) { out.gpa = m[1]; role = role.slice(0, m.index).trim(); } }
  if (section === 'education') Object.assign(out, { school: head.org }, head.join ? splitPair(role, 'major', 'degree', spaced(head.join), was) : zh ? splitPair(role, 'major', 'degree', ' ', was) : splitPair(role, 'degree', 'major', ' in ', was));
  else if (section === 'experience') Object.assign(out, { company: head.org, title: head.role });
  else Object.assign(out, { name: head.org, role: head.role.replace(/^[（(](.*)[）)]$/, '$1') });
  lines.forEach((line, n) => {
    // 成绩和课程那一行，或者自己在纸上加的；从备注来的照旧算备注
    const info = section === 'education' && (line.parts?.gpa || line.parts?.courses || !line.fieldIds.length); const found = info ? GPA.exec(line.text)?.[1] : undefined;
    const gpa = found && (found === line.parts?.gpa || SCORE.test(found)) ? found : undefined; const courses = info ? (line.parts?.courses ? COURSES : COURSES_NAMED).exec(line.text)?.[1] : undefined;
    if (gpa || courses) { if (gpa) out.gpa = gpa; if (courses) out.courses = courses; } else if (section === 'project' && !out.link && (line.text === line.parts?.link || ((line.parts?.link || (n === 0 && line.kind === 'text')) && LINK.test(line.text)))) out.link = line.text;
    else rest.push(line.text);
  });
  out[section === 'education' ? 'note' : 'description'] = rest.join('\n');
  return out;
}

/** 定稿上的内容拆回一格一格。每个值都是纸上的原文，拆不准的那一格不给 */
function finalFields({ doc }: FinalResume, saved: readonly ProfileField[]): ProfileField[] {
  const { lang } = doc; const out: ProfileField[] = [];
  // 早先存的定稿没记拼的时候各格是什么，看资料里的那几格
  const wasOf = (line: ResumeLine): Values => line.parts ?? Object.fromEntries(saved.filter((f) => line.fieldIds.includes(f.id)).map((f) => [f.key, f.value.trim()]));
  const put = (section: FieldSection, index: number, values: Values) => {
    // 还有【填：…】没补的不填，免得半成品进了表
    for (const [key, value] of Object.entries(values)) if (value && !value.match(PLACEHOLDER_PATTERN)) out.push({ id: `final.${lang}.${section}.${index}.${key}`, section, index, key, value, lang, quote: '' });
  };
  // 照原文写成一行、放在别的段里的获奖：去掉行首的叫法，按分隔符拆成一项一项
  let awards = 0;
  for (const line of printable(doc).sections.flatMap((s) => s.items)) {
    if (line.kind === 'entry' || line.of !== 'award') continue;
    const body = line.label && line.text.startsWith(line.label) ? line.text.slice(line.label.length) : line.text.replace(/^[^:：]{1,20}[:：]/, '');
    const was = [...new Set(saved.filter((f) => line.fieldIds.includes(f.id)).map((f) => f.index))].map((index) => Object.fromEntries(saved.filter((f) => line.fieldIds.includes(f.id) && f.index === index).map((f) => [f.key, f.value.trim()])));
    body.split(line.sep?.trim() || /[，,]/).map((x) => x.trim()).filter(Boolean).forEach((x, n) => put('award', awards++, splitAward(x, was[n] ?? {})));
  }
  // 每一行按它来自哪一格算是哪一类（照原文排的一段里可以有几类，ADR 0012）；纸上新加的跟着所在的经历或这一段走
  const known = new Map(saved.map((f) => [f.id, f.section]));
  const kindOf = (line: ResumeLine, fallback: FieldSection): FieldSection => {
    const kinds = [...new Set(line.fieldIds.flatMap((id) => known.get(id) ?? []))];
    return kinds.includes(fallback) ? fallback : kinds[0] ?? fallback;
  };
  const index: Partial<Record<FieldSection, number>> = {}; const text: Partial<Record<'skill' | 'intro', string[]>> = {};
  for (const { section, items } of printable(doc).sections) {
    // 一行都对不上「我的资料」的段（例如只写爱好的一段）：纸上新加的行也不知道该填哪一格，整段不填
    if (!items.some((item) => item.fieldIds.some((id) => known.has(id)))) continue;
    let entry: { section: FieldSection; head: ResumeLine & { kind: 'entry' }; lines: Exclude<ResumeLine, { kind: 'entry' }>[]; /** 照原文写在名称那一行的链接 */ link?: string } | undefined;
    const flush = () => {
      if (!entry) return;
      const values = entryValues(entry.section, entry.head, entry.lines, wasOf(entry.head), lang === 'zh');
      if (entry.link && !values.link) values.link = entry.link;
      // 职位是从下面的要点里认出来的（标题行上没有）：那句要点还在定稿上，就照资料里的填
      const roleKey = entry.section === 'experience' ? 'title' : entry.section === 'project' ? 'role' : undefined;
      if (roleKey && !values[roleKey]) for (const line of entry.lines) {
        const f = saved.find((x) => line.fieldIds.includes(x.id) && x.key === roleKey) ?? saved.find((x) => x.key === roleKey && x.section === entry!.section && line.fieldIds.some((id) => saved.find((y) => y.id === id)?.index === x.index && saved.find((y) => y.id === id)?.section === x.section) && line.text.includes(x.value.trim()));
        if (f && line.text.includes(f.value.trim())) { values[roleKey] = f.value.trim(); break; }
      }
      put(entry.section, (index[entry.section] = (index[entry.section] ?? -1) + 1), values); entry = undefined;
    };
    for (const item of items) {
      if (item.kind === 'entry') {
        flush(); const kind = kindOf(item, section);
        if (kind === 'education' || kind === 'experience' || kind === 'project') entry = { section: kind, head: item.free ? { ...item, role: '' } : item, lines: [], ...(kind === 'project' && item.parts?.link ? { link: LINK_IN.exec(`${item.org} ${item.role}`)?.[0] ?? (`${item.org} ${item.role}`.includes(item.parts.link) ? item.parts.link : undefined) } : {}) };
        continue;
      }
      if (item.of === 'award' || item.free) continue;
      const kind = kindOf(item, entry?.section ?? section);
      if (!FROM_FINAL.includes(kind)) continue;
      if (entry && kind === entry.section) entry.lines.push({ ...item, parts: wasOf(item) as Record<string, string> });
      else if (kind === 'skill' || kind === 'intro') (text[kind] ??= []).push(item.text);
      else if (kind === 'award') put('award', awards++, splitAward(item.text, wasOf(item)));
    }
    flush();
  }
  for (const kind of ['skill', 'intro'] as const) if (text[kind]) put(kind, 0, { [kind === 'skill' ? 'skills' : 'summary']: text[kind].join('\n') });
  return out;
}

/**
 * 定稿上印的电话、邮箱，和资料里现在的不一样。导入以后才在「我的资料」里改的才算：现在的电话、邮箱在导入的原文里也有，
 * 说明是在简历上特意改的，不提醒（ADR 0012 起简历照原文排，改资料不再改指纹，所以直接比内容）。没导入过的照旧看指纹
 */
export function staleContact(saved: Profile, job?: JobFinal & Pick<Job, 'resumeKept'>): ('phone' | 'email')[] {
  const final = job && finalOf(job); if (!final) return [];
  const imported = saved.resumes[final.doc.lang]?.text ?? ''; const importedDigits = imported.replace(/\D/g, '');
  // 选过「保持不变」的不算；没导入过、由条目拼的，资料没变（是在简历上特意改的）也不算
  const basis = paperBasis(saved, final.doc.lang);
  if (job.resumeKept?.[final.doc.lang] === basis || (!imported && final.basis === basis)) return [];
  const now = (key: string) => saved.fields.find((f) => f.section === 'basic' && f.key === key && f.value.trim())?.value.trim() ?? '';
  // 后面可能加了说明（「微信同号」），只取号码和地址那一段。链接里的数字不算
  const printed = printable(final.doc).contact; const digits = (text: string) => text.replace(/\D/g, '');
  const phones = printed.filter((text) => /^(?:电话|手机|phone|tel|mobile)|^[+\d\s().-]+$/i.test(text)).map((text) => digits(/\+?\d[\d\s().-]{5,}/.exec(text)?.[0] ?? '')).filter((one) => one.length >= 7);
  const emails = printed.flatMap((text) => text.match(/[\w.+-]+@[\w.-]+\w/g) ?? []).map((text) => text.toLowerCase());
  const phone = digits(now('phone')); const email = now('email').toLowerCase();
  return [...(phone && phones.length && !phones.some((one) => one.endsWith(phone) || phone.endsWith(one)) && !importedDigits.includes(phone) ? ['phone' as const] : []),
    ...(email && emails.length && !emails.includes(email) && !imported.toLowerCase().includes(email) ? ['email' as const] : [])];
}
