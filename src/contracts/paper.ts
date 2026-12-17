// 改简历页纸上的那一份（v0.3 任务单 18）：由「我的资料」拼出来，之后用户直接在上面改，只影响这个岗位，不写回资料。
// 草稿随改随存；点「保存定稿」「导出 PDF」才换掉定稿。岗位里存的是 resumeDraft 和 finalResume。
import type { Lang } from './common';
import { changeDecision, setChangeDecision, type Job, type TailoringChange } from './job';
import type { FieldSection, Profile } from './profile';
import { composedText, composeResume, resumeText, type ComposedResume } from './resume-doc';
import { withoutBullet } from './tailor-map';

/** 纸上一行。id 一直不变，合并、撤销、连线都靠它；fieldIds 是它来自资料里的哪几格，用户自己加的是空的 */
export type PaperLine = { id: string; fieldIds: string[] } & (
  | { kind: 'entry'; org: string; role: string; date: string }
  | { kind: 'bullet' | 'text'; text: string }
);
export interface PaperSection { section: FieldSection; title: string; items: PaperLine[] }
export interface PaperDoc { lang: Lang; name: string; contact: { id: string; text: string }[]; sections: PaperSection[] }

/** 一条建议落在纸上哪几行：lines 是改之前的样子，next 是采用以后的样子（空 = 删掉） */
export interface PaperMark { lines: PaperLine[]; next: PaperLine[]; /** 只改一行里的一小段：原来的和改后的 */ part?: { from: string; to: string } }
export interface ResumeDraft {
  doc: PaperDoc;
  marks: Record<string, PaperMark>;
  /** 处理过的建议。was：处理之前那几行的样子（可能已经手动改过），「重新查看建议」时放回去 */
  done: Record<string, { use: boolean; was: PaperLine[]; /** 删掉的行原来在谁后面，null = 这一段的第一行 */ after: string | null }>;
  /** 拼这份草稿时资料的样子（paperBasis），用来看资料后来变没变 */
  basis: string;
}
/** 这个岗位的定稿：网申时传的 PDF 就是它排出来的（fileId） */
export interface FinalResume { doc: PaperDoc; basis: string; fileId: string; savedAt: string }

const newId = () => crypto.randomUUID().slice(0, 8);
const copy = <T>(value: T): T => structuredClone(value);
/** 会印在简历上的内容的指纹。只用来比变没变 */
export function paperBasis(profile: Profile, lang: Lang): string {
  let hash = 5381;
  for (const char of composedText(composeResume(profile, lang))) hash = (Math.imul(hash, 33) ^ char.codePointAt(0)!) >>> 0;
  return hash.toString(36);
}

// ---------- 拼出一份 ----------

const lineOf = (line: PaperLine) => (line.kind === 'entry' ? [line.org, line.role, line.date].filter(Boolean).join(' ') : line.text);
const fold = (text: string) => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
/** 写成文字来比。chrome.storage 存取一次，对象里各格的先后会重排，所以按名字排好再比 */
export const stableText = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) ?? '';
const same = (a: unknown, b: unknown) => a === b || stableText(a) === stableText(b);
const allLines = (doc: PaperDoc) => doc.sections.flatMap((s) => s.items);
const sectionOf = (doc: PaperDoc, id: string) => doc.sections.find((s) => s.items.some((x) => x.id === id));

/** 经历的标题行整行改：公司或时间没动的话，中间就是职位 */
function nextEntry(line: PaperLine & { kind: 'entry' }, before: string, after: string): PaperLine | null {
  for (const key of ['org', 'role', 'date'] as const) if (line[key].includes(before)) return { ...line, [key]: line[key].replace(before, () => after) };
  const whole = lineOf(line); if (!whole.includes(before)) return null;
  const target = whole.replace(before, () => after).trim();
  if (!target.startsWith(line.org) || !target.endsWith(line.date)) return null;
  return { ...line, role: target.slice(line.org.length, line.date ? -line.date.length : undefined).trim() };
}
/** 一条建议在纸上的位置；找不到返回 null */
function locate(doc: PaperDoc, before: string, after: string | null): PaperMark | null {
  const wanted = before.split(/\r?\n/).map((l) => withoutBullet(l).trim()).filter(Boolean); if (!wanted.length) return null;
  const turned = (after ?? '').split(/\r?\n/).map((l) => withoutBullet(l).trim()).filter(Boolean);
  if (wanted.length === 1) {
    const one = wanted[0]!;
    const line = allLines(doc).find((x) => lineOf(x).includes(one)) ?? allLines(doc).find((x) => x.kind !== 'entry' && fold(x.text) === fold(one));
    if (!line) return null;
    if (line.kind === 'entry') { const next = turned.length === 1 && nextEntry(line, one, turned[0]!); return next ? { lines: [line], next: [next] } : null; }
    const full = (line.text.includes(one) ? line.text.replace(one, () => turned[0] ?? '') : turned[0] ?? '').trim();
    return { lines: [line], ...(line.text !== one && turned.length < 2 ? { part: { from: one, to: turned[0] ?? '' } } : {}), next: full ? [{ ...line, text: full }, ...turned.slice(1).map((text): PaperLine => ({ ...line, id: newId(), text }))] : [] };
  }
  for (const { items } of doc.sections) for (let i = 0; i + wanted.length <= items.length; i++) {
    const lines = items.slice(i, i + wanted.length);
    if (!lines.every((x, n) => x.kind !== 'entry' && fold(x.text) === fold(wanted[n]!))) continue;
    return { lines, next: turned.map((text, n): PaperLine => ({ ...(lines[n] ?? lines.at(-1)!), id: lines[n]?.id ?? newId(), text } as PaperLine)) };
  }
  return null;
}

/** 由资料拼一份，建议落到各行上；以前做过的决定照样算数 */
export function startDraft(profile: Profile, lang: Lang, job?: Pick<Job, 'tailoring' | 'progress'>): ResumeDraft {
  const resume = composeResume(profile, lang);
  const doc: PaperDoc = { lang, name: resume.name, contact: resume.contact.map((text, n) => ({ id: `c${n}`, text })),
    sections: resume.sections.map(({ section, title, items }) => ({ section, title, items: items.map((x, n): PaperLine => { const id = `${section}${n}`;
      return x.kind === 'entry' ? { id, kind: x.kind, org: x.org, role: x.role, date: x.date, fieldIds: x.fieldIds } : { id, kind: x.kind, text: x.text, fieldIds: x.fieldIds }; }) })) };
  let draft: ResumeDraft = { doc, marks: {}, done: {}, basis: paperBasis(profile, lang) };
  const tailoring = job?.tailoring;
  if (tailoring?.lang !== lang) return draft;
  for (const change of tailoring.changes) { const mark = locate(doc, change.before, change.after?.text ?? null); if (mark) draft.marks[change.id] = mark; }
  for (const change of tailoring.changes) {
    const mark = draft.marks[change.id]; const decision = changeDecision(job!, change); if (!mark || !decision) continue;
    if (decision !== 'edit') { draft = decideOnPaper(draft, change.id, decision === 'accept'); continue; }
    // 以前在旧页面手改过的：照改过的放，「重新查看建议」时仍看到生成的写法
    const edited = locate(draft.doc, change.before, change.userText ?? change.before);
    if (edited) draft = { ...decideOnPaper({ ...draft, marks: { ...draft.marks, [change.id]: edited } }, change.id, true), marks: draft.marks };
  }
  return draft;
}

// ---------- 建议 ----------

/** 还没处理、而且那一行还在纸上的 */
export const isPending = (draft: ResumeDraft, id: string): boolean => {
  const mark = draft.marks[id]; return !!mark && !draft.done[id] && mark.lines.every((l) => allLines(draft.doc).some((x) => x.id === l.id));
};
export const pendingOn = (draft: ResumeDraft, changes: readonly Pick<TailoringChange, 'id'>[]) => changes.filter((c) => isPending(draft, c.id));
/** 采用以后这一处会变成什么样 */
export const markText = (mark: PaperMark): string => mark.next.map(lineOf).join('\n');

const withSection = (doc: PaperDoc, section: PaperSection, items: PaperLine[]): PaperDoc => ({ ...doc, sections: doc.sections.map((s) => (s === section ? { ...s, items } : s)) });
export function decideOnPaper(draft: ResumeDraft, id: string, use: boolean): ResumeDraft {
  const mark = draft.marks[id]; const section = mark && sectionOf(draft.doc, mark.lines[0]!.id);
  if (!mark || !section || !isPending(draft, id)) return draft;
  const ids = new Set(mark.lines.map((l) => l.id)); const at = section.items.findIndex((x) => ids.has(x.id));
  const was = section.items.filter((x) => ids.has(x.id));
  const done = { ...draft.done, [id]: { use, was: copy(was), after: section.items[at - 1]?.id ?? null } };
  if (!use) return { ...draft, done };
  const next = mark.next.map((line, n): PaperLine => {
    const now = was[n]; const before = mark.lines[n];
    if (n > 0 || !now || !before || same(now, before)) return line;
    // 这一行已经变过（手动改过，或者先采用了同一行的另一条）：只换这条建议动的那一小段
    if (line.kind === 'entry' && now.kind === 'entry' && before.kind === 'entry') return { ...now, ...Object.fromEntries((['org', 'role', 'date'] as const).filter((k) => line[k] !== before[k]).map((k) => [k, line[k]])) };
    if (line.kind === 'entry' || now.kind === 'entry' || before.kind === 'entry') return line;
    return mark.part && now.text.includes(mark.part.from) ? { ...now, text: now.text.replace(mark.part.from, () => mark.part!.to) } : line;
  });
  const rest = section.items.filter((x) => !ids.has(x.id)); rest.splice(at, 0, ...next);
  return { ...draft, doc: withSection(draft.doc, section, rest), done };
}
/** 重新查看建议：那几行放回处理之前的样子 */
export function reopenOnPaper(draft: ResumeDraft, id: string): ResumeDraft {
  const mark = draft.marks[id]; const past = draft.done[id]; if (!mark || !past) return draft;
  const { [id]: _, ...done } = draft.done; if (!past.use) return { ...draft, done };
  const ids = new Set([...mark.next, ...mark.lines].map((l) => l.id)); const first = mark.lines[0]!.id;
  const section = sectionOf(draft.doc, mark.next[0]?.id ?? first) ?? draft.doc.sections.find((s) => s.items.some((x) => x.id === past.after)) ?? draft.doc.sections.find((s) => first.startsWith(s.section));
  if (!section) return draft;
  const here = section.items.findIndex((x) => ids.has(x.id)); const rest = section.items.filter((x) => !ids.has(x.id));
  rest.splice(here >= 0 ? here : section.items.findIndex((x) => x.id === past.after) + 1, 0, ...copy(past.was));
  return { ...draft, doc: withSection(draft.doc, section, rest), done };
}

// ---------- 在纸上改 ----------

export type PaperField = 'text' | 'org' | 'role' | 'date';
/** 光标在哪一格：姓名、一项联系方式，或者某一行 */
export interface PaperSpot { id: string; field: PaperField }
export const NAME = 'name';

export function setPaperText(doc: PaperDoc, { id, field }: PaperSpot, value: string): PaperDoc {
  if (id === NAME) return { ...doc, name: value };
  if (doc.contact.some((c) => c.id === id)) return { ...doc, contact: doc.contact.map((c) => (c.id === id ? { ...c, text: value } : c)) };
  return { ...doc, sections: doc.sections.map((s) => (s.items.some((x) => x.id === id) ? { ...s, items: s.items.map((x) => (x.id === id ? { ...x, [field]: value } as PaperLine : x)) } : s)) };
}
/** 在这一行下面加一句，返回新的那一行的 id */
export function addPaperLine(doc: PaperDoc, after: string, text = ''): [PaperDoc, string] {
  const section = sectionOf(doc, after); if (!section) return [doc, after];
  const id = newId(); const at = section.items.findIndex((x) => x.id === after) + 1; const above = section.items[at - 1]!;
  const bullet = above.kind === 'entry' ? ['education', 'experience', 'project'].includes(section.section) : above.kind === 'bullet';
  return [withSection(doc, section, section.items.toSpliced(at, 0, { id, kind: bullet ? 'bullet' : 'text', text, fieldIds: above.kind === 'entry' ? [] : text ? above.fieldIds : [] })), id];
}
/** 删一行；标题行是整段经历，连下面的几句一起 */
export function removePaperLine(doc: PaperDoc, id: string): PaperDoc {
  if (doc.contact.some((c) => c.id === id)) return { ...doc, contact: doc.contact.filter((c) => c.id !== id) };
  const section = sectionOf(doc, id); if (!section) return doc;
  const at = section.items.findIndex((x) => x.id === id); let n = 1;
  if (section.items[at]!.kind === 'entry') while (section.items[at + n] && section.items[at + n]!.kind !== 'entry') n++;
  return withSection(doc, section, section.items.toSpliced(at, n));
}

// ---------- 两个页面同时改 ----------

/** base 是我开始改的时候存着的，theirs 是现在存着的：我改过的用我的，别的用别处存的 */
export function mergeDraft(base: ResumeDraft, mine: ResumeDraft, theirs: ResumeDraft): ResumeDraft {
  const keys = <T>(b: Record<string, T>, m: Record<string, T>, t: Record<string, T>) => Object.fromEntries([...new Set([...Object.keys(m), ...Object.keys(t)])]
    .map((k) => [k, !same(m[k], b[k]) ? m[k] : t[k]] as const).filter((x): x is [string, T & {}] => x[1] !== undefined));
  return { ...theirs, doc: {
    ...theirs.doc, name: mine.doc.name !== base.doc.name ? mine.doc.name : theirs.doc.name,
    contact: mergeList(base.doc.contact, mine.doc.contact, theirs.doc.contact),
    sections: theirs.doc.sections.map((s) => { const of = (d: ResumeDraft) => d.doc.sections.find((x) => x.section === s.section)?.items ?? []; return { ...s, items: mergeList(of(base), of(mine), s.items) }; }),
  }, marks: keys(base.marks, mine.marks, theirs.marks), done: keys(base.done, mine.done, theirs.done) };
}
function mergeList<T extends { id: string }>(base: readonly T[], mine: readonly T[], theirs: readonly T[]): T[] {
  const was = new Map(base.map((x) => [x.id, x])); const my = new Map(mine.map((x) => [x.id, x]));
  // 我删掉的去掉；同一行的几格分开看
  const out = theirs.filter((x) => my.has(x.id) || !was.has(x.id)).map((x): T => {
    const m = my.get(x.id); const b = was.get(x.id); if (!m || !b) return m ?? x;
    return Object.fromEntries(Object.entries({ ...x, ...m }).map(([k]) => { const key = k as keyof T; return [k, !same(m[key], b[key]) ? m[key] : x[key]]; })) as unknown as T;
  });
  mine.forEach((x, i) => {
    if (out.some((o) => o.id === x.id)) return;
    const b = was.get(x.id); if (b && same(b, x)) return; // 别处删掉的，我没动过
    let at = -1; for (let n = i - 1; n >= 0 && at < 0; n--) at = out.findIndex((o) => o.id === mine[n]!.id);
    out.splice(at + 1, 0, x);
  });
  return out;
}

// ---------- 排 PDF ----------

/** 印出来的样子：首尾空白、空的行、空的段去掉 */
export function printable(doc: PaperDoc): ComposedResume {
  const t = (text: string) => text.replace(/\s+/g, ' ').trim();
  return { lang: doc.lang, name: t(doc.name), contact: doc.contact.map((c) => t(c.text)).filter(Boolean),
    sections: doc.sections.map(({ section, title, items }) => ({ section, title, items: items.map(({ id: _, ...x }) => (x.kind === 'entry' ? { ...x, org: t(x.org), role: t(x.role), date: t(x.date) } : { ...x, text: t(x.text) }))
      .filter((x) => (x.kind === 'entry' ? x.org || x.role || x.date : x.text)) })).filter((s) => s.items.length) };
}
export const samePaper = (a: PaperDoc, b: PaperDoc): boolean => a.lang === b.lang && composedText(printable(a)) === composedText(printable(b));
/** 「许若澜_澄溪科技.pdf」：文件名里不能用的符号去掉 */
export function finalFileName(name: string, company: string): string {
  const clean = (text: string) => text.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 60).trim();
  return `${[clean(name) || '简历', clean(company)].filter(Boolean).join('_')}.pdf`;
}
/** 纸上有没有能改的：资料里填过、识别出来过内容 */
export const hasPaper = (profile: Profile, lang: Lang): boolean => composeResume(profile, lang).sections.length > 0 && !!resumeText(profile, lang).trim();

// ---------- 存进岗位 ----------

/** 存草稿，同时把建议的决定记回改动清单（岗位详情和旧侧边栏还在读） */
export function withDraft<P extends Job>(job: P, draft: ResumeDraft): P {
  let next: P = { ...job, resumeDraft: draft };
  for (const change of job.tailoring?.lang === draft.doc.lang ? job.tailoring.changes : []) {
    if (!draft.marks[change.id]) continue;
    const now = changeDecision(next, change); const want = draft.done[change.id]?.use;
    if (want === undefined ? now !== null : want ? now !== 'accept' && now !== 'edit' : now !== 'reject') next = setChangeDecision(next, change.id, want === undefined ? null : want ? 'accept' : 'reject');
  }
  return next;
}
/** 网申正在用的定稿。用户后来换了别的文件、改回默认的，就不算了 */
export const finalOf = (job: Pick<Job, 'finalResume' | 'resumeFile'>): FinalResume | undefined => (job.finalResume && job.finalResume.fileId === job.resumeFile?.id ? job.finalResume : undefined);
