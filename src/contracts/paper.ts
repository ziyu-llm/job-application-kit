// 改简历页纸上的那一份（v0.3 任务单 18）：照导入的原简历排（任务单 20，ADR 0012；没导入过的由「我的资料」拼），之后用户直接在上面改，只影响这个岗位，不写回资料。
// 草稿随改随存；点「保存定稿」「导出 PDF」才换掉定稿。岗位里存的是 resumeDraft 和 finalResume。
import type { Lang } from './common';
import { changeDecision, type Job, type TailoringChange } from './job';
import type { FieldSection, Profile } from './profile';
import { composedText, composeResume, entryText, layoutResume, resumeOf, resumeText, SECTION_ORDER, type ComposedResume, type ResumeLine } from './resume-doc';
import { withoutBullet } from './tailor-map';

/** 纸上一行。id 一直不变，合并、撤销、连线都靠它；fieldIds 是它来自资料里的哪几格，用户自己加的是空的 */
export type PaperLine = { id: string } & ResumeLine;
export interface PaperSection { section: FieldSection; title: string; items: PaperLine[]; /** 照原文排的段才有（ResumeSection.key） */ key?: string }
/** 一份草稿里认段用的：照原文排的一类可以有几段，用 key；以前按类别拼的一类一段 */
export const sectionKey = (s: Pick<PaperSection, 'section' | 'key'>): string => s.key ?? s.section;
export interface PaperDoc { lang: Lang; name: string; contact: { id: string; text: string }[]; sections: PaperSection[] }

/** 一条建议落在纸上哪几行：lines 是改之前的样子，next 是采用以后的样子（空 = 删掉） */
export interface PaperMark { lines: PaperLine[]; next: PaperLine[]; /** 只改一行里的一小段：原来的和改后的 */ part?: { from: string; to: string } }
export interface ResumeDraft {
  doc: PaperDoc;
  marks: Record<string, PaperMark>;
  /** 处理过的建议。was：处理之前那几行的样子（可能已经手动改过），「重新查看建议」时放回去 */
  done: Record<string, { use: boolean; was: PaperLine[]; /** 删掉的行原来在谁后面，null = 这一段的第一行 */ after: string | null; /** 第几个处理的 */ n?: number }>;
  /** 拼这份草稿时资料的样子（paperBasis），用来看资料后来变没变 */
  basis: string;
}
/**
 * 存着的草稿按现在的先后排（sectionOrder）。各段按种类存，只调先后，不动内容；
 * 读存着的草稿都要过一遍，这样以前按平常先后存的，打开时也照原简历的先后。
 */
export function inSectionOrder(draft: ResumeDraft, order: readonly FieldSection[]): ResumeDraft {
  // 照原文排的草稿本来就是原文的先后
  if (draft.doc.sections.some((s) => s.key)) return draft;
  const rank = (s: FieldSection) => { const i = order.indexOf(s); return i < 0 ? SECTION_ORDER.indexOf(s) + order.length : i; };
  const sections = draft.doc.sections.toSorted((a, b) => rank(a.section) - rank(b.section));
  return sections.every((s, i) => s === draft.doc.sections[i]) ? draft : { ...draft, doc: { ...draft.doc, sections } };
}
/** 这个岗位的定稿：网申时传的 PDF 就是它排出来的（fileId） */
export interface FinalResume { doc: PaperDoc; basis: string; fileId: string; savedAt: string }

const newId = () => crypto.randomUUID().slice(0, 8);
const copy = <T>(value: T): T => structuredClone(value);
const hashOf = (text: string) => { let hash = 5381; for (const char of text) hash = (Math.imul(hash, 33) ^ char.codePointAt(0)!) >>> 0; return hash.toString(36); };
/**
 * 会印在简历上的内容的指纹。只用来比变没变。照原文排的（ADR 0012）以「o:」开头，只看导入的原文和哪次导入的，
 * 所以改「我的资料」不算变，重新导入了简历才算；以前按条目拼的草稿是旧写法，和它比一定不一样，改简历页据此提示换成照原文排。
 * 没导入过的照旧由条目拼：各段按平常的先后算，只是改成照原文的先后排，不算资料变了
 */
/**
 * 照原文排的规则第几版。改了 layoutResume 认段、认行的规则、同一份原文会排成不一样的，就加 1：
 * 以前生成的简历提示「旧排法生成的」，点「重新生成」只重排、不调模型。
 * 2（2026-12-17）：不在常见叫法里的段标题（「技能与语言」）也认得，以前被排进上一段
 */
export const LAYOUT_RULES = 3;
const ORIGINAL = /^o(\d*):/;
export function paperBasis(profile: Profile, lang: Lang): string {
  // 照原文排的：只看导入的原文和哪次导入的，「我的资料」改了不算（ADR 0012）
  const imported = profile.resumes[lang];
  if (imported && layoutResume(profile, lang)) return `o${LAYOUT_RULES}:${hashOf(`${imported.importedAt}\n${imported.text}`)}`;
  const resume = composeResume(profile, lang);
  // 段标题照原简历的叫法（2026-12-17），只是写法，不算资料变了
  const sections = resume.sections.toSorted((a, b) => SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section)).map((s) => ({ ...s, title: s.section }));
  return hashOf(composedText({ ...resume, sections }));
}
/**
 * 简历生成以后哪里变了（then 是生成时的 paperBasis，now 是现在的）：资料变了（由条目拼的）、重新导入了原简历，
 * 还是照原文排的规则变了 / 以前按类别拼的（layout，提示「旧排法生成的」）
 */
export function basisChange(then: string, now: string): 'layout' | 'imported' | 'profile' {
  const was = ORIGINAL.exec(then); const is = ORIGINAL.exec(now);
  if (!is) return 'profile';
  return was && was[1] === is[1] ? 'imported' : 'layout';
}

// ---------- 拼出一份 ----------

const lineOf = (line: PaperLine) => (line.kind === 'entry' ? entryText(line) : line.text);
const fold = (text: string) => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
/** 写成文字来比。chrome.storage 存取一次，对象里各格的先后会重排，所以按名字排好再比 */
export const stableText = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) ?? '';
const same = (a: unknown, b: unknown) => a === b || stableText(a) === stableText(b);
const allLines = (doc: PaperDoc) => doc.sections.flatMap((s) => s.items);
const sectionOf = (doc: PaperDoc, id: string) => doc.sections.find((s) => s.items.some((x) => x.id === id));

/** 经历标题行上能改的几格 */
const ENTRY_FIELDS = ['org', 'role', 'date', 'place'] as const;
/** 经历的标题行整行改：公司或时间没动的话，中间就是职位 */
function nextEntry(line: PaperLine & { kind: 'entry' }, before: string, after: string): PaperLine | null {
  for (const key of ENTRY_FIELDS) if ((line[key] ?? '').includes(before)) return { ...line, [key]: line[key]!.replace(before, () => after) };
  // 下面按「名称 职位 时间」拆，职位在前或者带地点的不拆
  const whole = lineOf(line); if (!whole.includes(before) || line.layout?.first === 'role' || line.place) return null;
  const target = whole.replace(before, () => after).trim();
  if (!target.startsWith(line.org) || !target.endsWith(line.date)) return null;
  const role = target.slice(line.org.length, line.date ? -line.date.length : undefined).trim();
  return { ...line, role: line.sep && role.startsWith(line.sep) ? role.slice(line.sep.length).trim() : role };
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
  const resume = resumeOf(profile, lang);
  const doc: PaperDoc = { lang, name: resume.name, contact: resume.contact.map((text, n) => ({ id: `c${n}`, text })),
    sections: resume.sections.map(({ section, title, items, key }) => ({ section, title, ...(key ? { key } : {}), items: items.map((x, n): PaperLine => { const id = key ? `${key}-${n}` : `${section}${n}`; // 不用「.」：纸上用「行号.字段」认位置
      if (x.kind === 'entry') return { ...x, id };
      const { raw: _, ...line } = x; return { ...line, id }; }) })) };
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
  const done = { ...draft.done, [id]: { use, was: copy(was), after: section.items[at - 1]?.id ?? null, n: Math.max(0, ...Object.values(draft.done).map((d) => d.n ?? 0)) + 1 } };
  if (!use) return { ...draft, done };
  const next = mark.next.map((line, n): PaperLine => {
    const now = was[n]; const before = mark.lines[n];
    if (n > 0 || !now || !before || same(now, before)) return line;
    // 这一行已经变过（手动改过，或者先采用了同一行的另一条）：只换这条建议动的那一小段
    if (line.kind === 'entry' && now.kind === 'entry' && before.kind === 'entry') return { ...now, ...Object.fromEntries(ENTRY_FIELDS.filter((k) => line[k] !== before[k]).map((k) => [k, line[k]])) };
    if (line.kind === 'entry' || now.kind === 'entry' || before.kind === 'entry') return line;
    return mark.part && now.text.includes(mark.part.from) ? { ...now, text: now.text.replace(mark.part.from, () => mark.part!.to) } : line;
  });
  const rest = section.items.filter((x) => !ids.has(x.id)); rest.splice(at, 0, ...next);
  return { ...draft, doc: withSection(draft.doc, section, rest), done };
}
const touches = (draft: ResumeDraft, id: string) => new Set([...draft.marks[id]?.lines ?? [], ...draft.marks[id]?.next ?? []].map((l) => l.id));
/** 重新查看建议：那几行放回处理之前的样子。同一句上后来又采用了别的建议，也一起放回待处理，免得记着「已采用」、纸上却没有 */
export function reopenOnPaper(draft: ResumeDraft, id: string): ResumeDraft {
  const mark = draft.marks[id]; const past = draft.done[id]; if (!mark || !past) return draft;
  if (!past.use) { const { [id]: _, ...done } = draft.done; return { ...draft, done }; }
  const ids = touches(draft, id); const first = mark.lines[0]!.id;
  const later = Object.keys(draft.done).filter((other) => other === id || (draft.done[other]!.use && (draft.done[other]!.n ?? 0) > (past.n ?? 0) && [...touches(draft, other)].some((x) => ids.has(x))));
  for (const other of later) for (const x of touches(draft, other)) ids.add(x);
  const done = Object.fromEntries(Object.entries(draft.done).filter(([key]) => !later.includes(key)));
  const section = sectionOf(draft.doc, mark.next[0]?.id ?? first) ?? draft.doc.sections.find((s) => s.items.some((x) => x.id === past.after)) ?? draft.doc.sections.find((s) => first.startsWith(s.key ? `${s.key}-` : s.section));
  if (!section) return draft;
  const here = section.items.findIndex((x) => ids.has(x.id)); const rest = section.items.filter((x) => !ids.has(x.id));
  rest.splice(here >= 0 ? here : section.items.findIndex((x) => x.id === past.after) + 1, 0, ...copy(past.was));
  return { ...draft, doc: withSection(draft.doc, section, rest), done };
}
/** 每一行「重新查看」的是最后处理的那条 */
export function reopenable(draft: ResumeDraft): Map<string, string> {
  return new Map(Object.entries(draft.done).sort(([, a], [, b]) => (a.n ?? 0) - (b.n ?? 0)).flatMap(([id, { use }]) => {
    const line = (use ? draft.marks[id]?.next : draft.marks[id]?.lines)?.[0]; return line ? [[line.id, id] as const] : []; }));
}
/** 最后采用的那条删句建议。句子已经不在纸上，只能从别处找回 */
export const lastCut = (draft: ResumeDraft): string | undefined => Object.entries(draft.done).filter(([id, d]) => d.use && draft.marks[id]?.next.length === 0).sort(([, a], [, b]) => (b.n ?? 0) - (a.n ?? 0))[0]?.[0];

// ---------- 在纸上改 ----------

export type PaperField = 'text' | (typeof ENTRY_FIELDS)[number];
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
  const mineOnly = mine.doc.sections.filter((s) => !theirs.doc.sections.some((x) => sectionKey(x) === sectionKey(s)) && !base.doc.sections.some((x) => sectionKey(x) === sectionKey(s)));
  // 只有我这边有的段，放在我这边排在它前面的那段后面
  const sections = [...theirs.doc.sections];
  for (const s of mineOnly) {
    const before = mine.doc.sections.slice(0, mine.doc.sections.indexOf(s)).findLast((x) => sections.some((y) => sectionKey(y) === sectionKey(x)));
    sections.splice(before ? sections.findIndex((y) => sectionKey(y) === sectionKey(before)) + 1 : 0, 0, { ...s, items: [] });
  }
  return { ...theirs, basis: mine.basis !== base.basis ? mine.basis : theirs.basis, doc: {
    ...theirs.doc, name: mine.doc.name !== base.doc.name ? mine.doc.name : theirs.doc.name,
    contact: mergeList(base.doc.contact, mine.doc.contact, theirs.doc.contact),
    sections: sections.map((s) => { const of = (d: ResumeDraft) => d.doc.sections.find((x) => sectionKey(x) === sectionKey(s))?.items ?? []; return { ...s, items: mergeList(of(base), of(mine), s.items) }; }),
  }, marks: keys(base.marks, mine.marks, theirs.marks), done: keys(base.done, mine.done, theirs.done) };
}
/** 这一行属于哪段经历的标题行 */
const ownerOf = <T extends { id: string }>(list: readonly T[], at: number): T | undefined => list.slice(0, at).findLast((x) => 'kind' in x && x.kind === 'entry');
const isEntry = (x: { id: string }) => 'kind' in x && x.kind === 'entry';
function mergeList<T extends { id: string }>(base: readonly T[], mine: readonly T[], theirs: readonly T[]): T[] {
  const was = new Map(base.map((x) => [x.id, x])); const my = new Map(mine.map((x) => [x.id, x]));
  // 我删掉的去掉；同一行的几格分开看
  // 一边删了整段经历，另一边在里面加了句或改了句：标题行留着，免得那句跑到别的公司下面
  const there = new Set(theirs.map((x) => x.id));
  const added = (x: T) => !there.has(x.id) && !(was.has(x.id) && same(was.get(x.id), x));
  const owners = new Set([...theirs.flatMap((x, n) => (!isEntry(x) && !was.has(x.id) ? ownerOf(theirs, n)?.id ?? [] : [])), ...mine.flatMap((x, n) => (!isEntry(x) && added(x) ? ownerOf(mine, n)?.id ?? [] : []))]);
  const out = theirs.filter((x) => my.has(x.id) || !was.has(x.id) || owners.has(x.id)).map((x): T => {
    const m = my.get(x.id); const b = was.get(x.id); if (!m || !b) return m ?? x;
    return Object.fromEntries(Object.entries({ ...x, ...m }).map(([k]) => { const key = k as keyof T; return [k, !same(m[key], b[key]) ? m[key] : x[key]]; })) as unknown as T;
  });
  mine.forEach((x, i) => {
    if (out.some((o) => o.id === x.id)) return;
    if (!added(x) && !owners.has(x.id)) return; // 别处删掉的，我没动过
    let at = -1; for (let n = i - 1; n >= 0 && at < 0; n--) at = out.findIndex((o) => o.id === mine[n]!.id);
    out.splice(at + 1, 0, x);
  });
  return out;
}

/** 联系方式是哪一种。只认得出带说法的电话、邮箱 */
const contactKind = (text: string) => /^(电话|邮箱|Phone|Email)\s*[:：]/i.exec(text)?.[1]?.toLowerCase();
/** 重新拼的一份，照文字沿用原来的编号，对不上的给新编号（资料没变过的，同一个编号还是同一行，照旧）。编号对得上，合并和撤销才不会张冠李戴 */
function renumber(old: ResumeDraft, fresh: ResumeDraft): ResumeDraft {
  const left = allLines(old.doc); const ids = new Map<string, string>();
  const lines = [...allLines(fresh.doc), ...Object.values(fresh.marks).flatMap((m) => [...m.lines, ...m.next]), ...Object.values(fresh.done).flatMap((d) => d.was)];
  for (const line of lines) { if (ids.has(line.id)) continue; const at = left.findIndex((x) => lineOf(x) === lineOf(line)); if (at >= 0) ids.set(line.id, left.splice(at, 1)[0]!.id); }
  for (const line of lines) { if (ids.has(line.id)) continue; const at = old.basis === fresh.basis ? left.findIndex((x) => x.id === line.id) : -1; ids.set(line.id, at < 0 ? newId() : left.splice(at, 1)[0]!.id); }
  const contacts = [...old.doc.contact]; const take = (is: (c: PaperDoc['contact'][number]) => boolean) => { const at = contacts.findIndex(is); return at < 0 ? undefined : contacts.splice(at, 1)[0]!.id; };
  const contact = fresh.doc.contact.map((c) => ({ ...c, was: take((x) => x.text === c.text) }))
    .map(({ was, ...c }) => ({ ...c, id: was ?? take((x) => !!contactKind(c.text) && contactKind(x.text) === contactKind(c.text)) ?? (old.basis === fresh.basis ? take((x) => x.id === c.id) : undefined) ?? newId() }));
  const turn = (line: PaperLine): PaperLine => ({ ...line, id: ids.get(line.id)! });
  return { ...fresh, doc: { ...fresh.doc, contact, sections: fresh.doc.sections.map((s) => ({ ...s, items: s.items.map(turn) })) },
    marks: Object.fromEntries(Object.entries(fresh.marks).map(([id, m]) => [id, { ...m, lines: m.lines.map(turn), next: m.next.map(turn) }])),
    done: Object.fromEntries(Object.entries(fresh.done).map(([id, d]) => [id, { ...d, was: d.was.map(turn), after: d.after && (ids.get(d.after) ?? d.after) }])) };
}
/** 用新资料重新拼一份：处理过的建议照用，手动改过的换掉。不调用模型 */
export const rebuildDraft = (profile: Profile, job: Job, old: ResumeDraft): ResumeDraft => renumber(old, startDraft(profile, old.doc.lang, withDraft(job, old)));

/**
 * 生成新建议的这段时间里又改了简历：把这些修改搬到新的一份上。base 是点生成时的样子，fresh 是照新建议拼的。
 * 点生成之前的修改不搬，点之前说明过会被替换。没有新修改返回 null。
 */
export function carryOver(base: ResumeDraft, mine: ResumeDraft, fresh: ResumeDraft): ResumeDraft | null {
  if (same(base.doc, mine.doc)) return null;
  // 资料变过，或者用新资料重新生成过，同一个编号可能已经不是同一句
  const next = renumber(base, fresh);
  return { ...next, doc: mergeDraft(base, mine, next).doc };
}

// ---------- 排 PDF ----------

/** 印出来的样子：首尾空白、空的行、空的段去掉 */
export function printable(doc: PaperDoc): ComposedResume {
  const t = (text: string) => text.replace(/\s+/g, ' ').trim();
  return { lang: doc.lang, name: t(doc.name), contact: doc.contact.map((c) => t(c.text)).filter(Boolean),
    sections: doc.sections.map(({ section, title, items, key }) => ({ section, title, ...(key ? { key } : {}), items: items.map(({ id: _, ...x }) => (x.kind === 'entry' ? { ...x, org: t(x.org), role: t(x.role), date: t(x.date), ...(x.place !== undefined ? { place: t(x.place) } : {}) } : { ...x, text: t(x.text) }))
      .filter((x) => (x.kind === 'entry' ? x.org || x.role || x.date || x.place : x.text)) })).filter((s) => s.items.length) };
}
export const samePaper = (a: PaperDoc, b: PaperDoc): boolean => a.lang === b.lang && composedText(printable(a)) === composedText(printable(b));
/** 「许若澜_澄溪科技.pdf」：文件名里不能用的符号去掉 */
export function finalFileName(name: string, company: string): string {
  const clean = (text: string) => text.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 60).trim();
  return `${[clean(name) || '简历', clean(company)].filter(Boolean).join('_')}.pdf`;
}
/** 纸上有没有能改的：资料里填过、识别出来过内容 */
export const hasPaper = (profile: Profile, lang: Lang): boolean => resumeOf(profile, lang).sections.length > 0 && !!resumeText(profile, lang).trim();

// ---------- 存进岗位 ----------

/**
 * 存草稿，同时把建议的决定记回改动清单（岗位详情还在读；填网申只看定稿）。
 * 旧清单（没有 perChange）一次把每条都写明：不然存了定稿、这一步算做完以后，没处理的会被当成全部采用。
 */
export function withDraft<P extends Job>(job: P, draft: ResumeDraft): P {
  const t = job.tailoring; if (!t) return { ...job, resumeDraft: draft };
  const changes = t.changes.map((c) => {
    const { decision: _, ...rest } = c; const now = changeDecision(job, c);
    const use = draft.done[c.id]?.use;
    const decision = t.lang !== draft.doc.lang || !draft.marks[c.id] ? now : use === undefined ? null : !use ? 'reject' : now === 'edit' ? 'edit' : 'accept';
    return decision ? { ...rest, decision } : rest;
  });
  return { ...job, resumeDraft: draft, tailoring: { ...t, changes, perChange: true } };
}
/** 网申正在用的定稿。用户后来换了别的文件、改回默认的，就不算了 */
export const finalOf = (job: Pick<Job, 'finalResume' | 'resumeFile'>): FinalResume | undefined => (job.finalResume && job.finalResume.fileId === job.resumeFile?.id ? job.finalResume : undefined);
