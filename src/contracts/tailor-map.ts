// 第 3 轮补（2026-11-22 产品负责人定）：改简历页要像原型那样把简历排成一张纸（按经历分段、学校名大字、日期靠右），
// 不能把简历原文一行行贴出来。改动清单里的 before 是整份简历文字（tailoringBase）的子串，排版用的是拆出来的字段，
// 这个文件负责把每条改动对到具体字段上，并给出「教育经历，北岭大学，硕士」这样的位置说明。
// 侧边栏和管理页都用这里的函数，两边说法一致。
import type { Lang } from './common';
import type { TailoringChange } from './job';
import type { FieldSection, Profile, ProfileField } from './profile';

export const FIELD_SECTION_LABELS: Record<FieldSection, string> = {
  basic: '基本信息', intro: '个人简介', education: '教育经历', experience: '实习经历', project: '项目经历', skill: '专业技能', award: '证书和获奖', language: '语言', link: '链接',
};

/** 一条改动落在哪个字段上。start / end 是在 field.value 里的位置（左闭右开），已经去掉了行首的「- 」「• 」 */
export interface ChangeSpot {
  changeId: string;
  fieldId: string;
  section: FieldSection;
  index: number;
  key: string;
  start: number;
  end: number;
}

/**
 * 对不到单个字段、但原文里有的那一行，画在纸上的哪里（2026-11-23 产品负责人定：不要单列「其它改动」，改哪里就标在简历上那个地方）。
 * - heading：这一行是某一段的标题（例如原文里的「EDUCATION & HONORS」）。画在那一段标题的位置上，代替统一写的「教育经历」。
 * - after：画在这条经历的后面，单独一行（原文里它在这条经历之后、下一个字段之前，或者它本身跨了这条经历的几个字段）。
 * - top：原文里它在所有字段之前，画在纸的最前面。
 */
export type LinePlace =
  | { kind: 'heading'; section: FieldSection }
  | { kind: 'after'; section: FieldSection; index: number }
  | { kind: 'top' };

/** 简历原文里没拆进任何字段（或跨了几个字段）的一行，上面有改动。界面按 place 把这一行画到纸上，再用 fieldSegments 切出改动 */
export interface ChangeLine {
  /** 这一行在简历文字（传进来的 resumes[lang].text）里的位置，左闭右开；不含行首的列表符号和两头的空白。改动跨了几行时是这几行 */
  start: number;
  end: number;
  place: LinePlace;
  /** 这一行上的改动。start / end 相对这一行的开头，可以直接交给 fieldSegments(text.slice(line.start, line.end), line.spots) */
  spots: { changeId: string; start: number; end: number }[];
}

export interface ChangeMap {
  /** changeId → 位置。只有能完整落进某个字段的改动才在这里 */
  spots: Record<string, ChangeSpot>;
  /** 落不进单个字段、但原文里找得到的改动，按原文里的先后排。同一行上的几条改动合在一个 ChangeLine 里 */
  lines: ChangeLine[];
  /** 原文和字段里都找不到的改动 id（简历换过、或这种语言的简历没导入）。简历上没有这句话，界面不画它们 */
  unplaced: string[];
}

/** 行首的列表符号：「- 」「• 」「· 」「* 」，以及前面的空白 */
const BULLET = /^\s*(?:[-•·*]\s+)?/;

/** 去掉一句话行首的列表符号，给界面显示用（改后句、改动列表的标题）。不改中间的内容 */
export function withoutBullet(text: string): string {
  return text.replace(BULLET, '');
}

/** description 里的一行。start / end 是这一行正文在 value 里的位置（左闭右开，不含行首的列表符号和空白） */
export interface DescriptionLine {
  start: number;
  end: number;
  /** 这一行画不画圆点 */
  bullet: boolean;
}

/**
 * 把经历的 description 按行分开，并说明每一行是不是 bullet（2026-11-23 产品负责人：「项目概览和技术栈不能和后面的 bullet points 混在一起」）。
 * 规则：行首带列表符号（「- 」「• 」「· 」「* 」）的是 bullet，不带的是普通一段，按原来的顺序排。
 * 整段没有任何一行带列表符号时（粘贴的文字、圆点是画出来的 PDF、旧数据），照旧每行都当 bullet。
 * 空行跳过。简历页和改简历页都用这个函数，两边画法一致。
 */
export function descriptionLines(value: string): DescriptionLine[] {
  const lines: DescriptionLine[] = [];
  for (const line of value.matchAll(/[^\r\n]+/g)) {
    const body = withoutBullet(line[0]);
    if (!body.trim()) continue;
    const end = line.index + line[0].length;
    lines.push({ start: end - body.length, end, bullet: /^\s*[-•·*]\s/.test(line[0]) });
  }
  const marked = lines.some((line) => line.bullet);
  return marked ? lines : lines.map((line) => ({ ...line, bullet: true }));
}

function occurrences(text: string, part: string): number[] {
  const out: number[] = [];
  if (!part) return out;
  for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) out.push(i);
  return out;
}

/**
 * 比较用的写法：去掉所有空白、统一全角半角和大小写（和 honesty 的 normalize 同一个意思，这里只取对位需要的部分，
 * contracts 不能反过来引用 honesty）。at[i] 记下压缩后第 i 个字符来自原字符串的哪个位置，用来把位置换算回去。
 * 为什么要这样（2026-11-23）：PDF 折行会在句子中间留下换行，模型拆字段时常把它接回去，
 * 查编造时本来就不看空白所以能通过，但逐字对位就对不上，改动全掉进「其它改动」。
 */
interface Folded { s: string; at: number[] }
export function foldText(text: string): Folded {
  let s = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    const n = ch.normalize('NFKC').toLowerCase().replace(/[–—−]/g, '-').replace(/\s+/gu, '');
    for (let k = 0; k < n.length; k++) at.push(i);
    s += n;
    i += ch.length;
  }
  return { s, at };
}

/** 压缩后 [s, e) 这一段，换回原字符串里的 [start, end) */
function unfold(src: string, f: Folded, s: number, e: number): [number, number] {
  const last = f.at[e - 1]!;
  return [f.at[s]!, last + String.fromCodePoint(src.codePointAt(last)!).length];
}

/**
 * 字段的 value 在（压缩后的）简历原文里的所有位置 [开始, 结束, 所在 quote 的开始]：先找 quote，再在 quote 里找 value；quote 里没有就直接找 value。
 * quote 的开始用来判断标题：「SKILLS」下一行是「Languages: Python, SQL」、字段只取了「Python, SQL」时，中间的「Languages:」属于这个字段的原文片段，不算隔着别的内容。
 */
export function valueSpans(text: string, quote: string, value: string): [number, number, number][] {
  if (!value) return [];
  const inQuote = quote ? quote.indexOf(value) : -1;
  return inQuote >= 0
    ? occurrences(text, quote).map((q) => [q + inQuote, q + inQuote + value.length, q])
    : occurrences(text, value).map((v) => [v, v + value.length, v]);
}

/**
 * 把改动对到字段上。规则（比较时一律不看空白、不分全角半角，见 fold）：
 * - 先用 resumes[lang].text 当坐标；字段只看 lang 相同或 shared 的。
 *   before 去掉行首列表符号和首尾空白以后，在原文里的位置要整个落在某个字段 value 的位置里，才算对上；
 *   有好几个字段都包住它时取最短的那个（最具体）。before 在原文里出现多次时，取第一个能对上的。
 *   原文里同名的学校、公司靠这一步按所在行分开。
 * - 原文里对不上的（例如用户手改过这个字段，value 已经不在原文里），再直接在各字段的 value 里找，取最短的那个。
 * - 落不进单个字段、但原文里有的（分段标题、没拆成字段的行、跨了几个字段的句子），进 lines：
 *   取 before 在原文里第一次出现的位置，扩成整行，再看它在哪两个字段之间，定出画在纸上的哪里（见 LinePlace）。
 *   当路标的字段只用在原文里恰好出现一次的，免得「Python」这种到处都有的词把位置带偏。
 *   算标题的条件：只有一行、不超过 60 个字、这一行里没有字段的内容、后面紧跟着（中间没有别的字）另一段的第一个字段。
 * - 原文和字段里都找不到的进 unplaced，不猜。
 */
export function mapChangesToFields(profile: Pick<Profile, 'resumes' | 'fields'>, lang: Lang, changes: readonly Pick<TailoringChange, 'id' | 'before'>[]): ChangeMap {
  const text = foldText(profile.resumes[lang]?.text ?? '');
  const fields = profile.fields.filter((f) => f.lang === lang || f.lang === 'shared').map((field) => ({ field, value: foldText(field.value) }));
  const spans = fields.flatMap(({ field, value }) => valueSpans(text.s, foldText(field.quote ?? '').s, value.s).map(([s, e, q]) => ({ field, value, s, e, q })));
  const map: ChangeMap = { spots: {}, lines: [], unplaced: [] };
  const loose: { id: string; a: number; b: number }[] = [];
  for (const change of changes) {
    const core = foldText(withoutBullet(change.before).trim()).s;
    let best: { field: ProfileField; value: Folded; from: number } | undefined;
    let bestLen = Infinity;
    for (const at of core ? occurrences(text.s, core) : []) {
      for (const span of spans) {
        if (span.s <= at && at + core.length <= span.e && span.e - span.s < bestLen) {
          best = { field: span.field, value: span.value, from: at - span.s };
          bestLen = span.e - span.s;
        }
      }
      if (best) break;
    }
    if (!best && core) {
      for (const { field, value } of fields) {
        const from = value.s.indexOf(core);
        if (from >= 0 && value.s.length < bestLen) { best = { field, value, from }; bestLen = value.s.length; }
      }
    }
    if (!best) {
      const at = core ? text.s.indexOf(core) : -1;
      if (at >= 0) loose.push({ id: change.id, a: at, b: at + core.length });
      else map.unplaced.push(change.id);
      continue;
    }
    const { field } = best;
    const [start, end] = unfold(field.value, best.value, best.from, best.from + core.length);
    map.spots[change.id] = { changeId: change.id, fieldId: field.id, section: field.section, index: field.index, key: field.key, start, end };
  }
  if (!loose.length) return map;

  const raw = profile.resumes[lang]?.text ?? '';
  const seen = new Map<string, number>();
  for (const span of spans) seen.set(span.field.id, (seen.get(span.field.id) ?? 0) + 1);
  const anchors = spans.filter((span) => seen.get(span.field.id) === 1);
  for (const { id, a, b } of loose) {
    const [start, end] = unfold(raw, text, a, b);
    let lineStart = raw.lastIndexOf('\n', start - 1) + 1;
    const nl = raw.indexOf('\n', end);
    let lineEnd = nl < 0 ? raw.length : nl;
    lineStart += Math.min(BULLET.exec(raw.slice(lineStart, lineEnd))![0].length, start - lineStart);
    while (lineEnd > end && /\s/.test(raw[lineEnd - 1]!)) lineEnd--;

    const la = foldedIndex(text, lineStart);
    const lb = foldedIndex(text, lineEnd);
    // 这一行结束之前开始的最后一个路标：行里夹着字段内容时（整行跨了学位、专业、绩点），就是行里的那个字段
    const prev = anchors.filter((span) => span.s < lb).sort((x, y) => y.s - x.s)[0];
    const next = spans.filter((span) => span.s >= lb).sort((x, y) => x.s - y.s)[0];
    const heading = next !== undefined && next.field.section !== 'basic' && prev?.field.section !== next.field.section
      && lineEnd - lineStart <= 60 && !raw.slice(lineStart, lineEnd).includes('\n')
      && !/[\p{L}\p{N}]/u.test(text.s.slice(lb, Math.max(lb, next.q)))
      && !anchors.some((span) => span.s < lb && span.e > la);
    const place: LinePlace = heading ? { kind: 'heading', section: next.field.section }
      : prev ? { kind: 'after', section: prev.field.section, index: prev.field.index }
      : { kind: 'top' };
    const spot = { changeId: id, start: start - lineStart, end: end - lineStart };
    const same = map.lines.find((line) => line.start === lineStart && line.end === lineEnd);
    if (same) same.spots.push(spot);
    else map.lines.push({ start: lineStart, end: lineEnd, place, spots: [spot] });
  }
  map.lines.sort((x, y) => x.start - y.start);
  for (const line of map.lines) line.spots.sort((x, y) => x.start - y.start);
  return map;
}

/**
 * 每一段在简历原文里写的标题，例如 { experience: '实践经历', education: 'EDUCATION & HONORS' }（任务单 06，2026-12-10）。
 * 改简历页用它代替统一写的「实习经历」等；原文里找不到这一段的标题时不给，界面退回统一叫法。
 * 判断和 mapChangesToFields 里「算标题」是同一套条件：只有一行、这一行里没有字段的内容、
 * 后面紧跟着（中间没有别的字）另一段的第一个字段、上一个路标属于别的段。
 * 另外多几条，免得把上一段没拆进字段的句子当成标题：不带列表符号、不超过 30 个字、除了开头的编号（「2. 实践经历」）和结尾括号里的年份（「项目经历（2024–2026）」）没有数字、
 * 不以句号逗号分号结尾、冒号后面没有别的内容（「技术栈：Python」不算，「Skills:」算）。
 * 同一段有好几个候选时取原文里最前面的那个。
 */
export function sectionHeadings(profile: Pick<Profile, 'resumes' | 'fields'>, lang: Lang): Partial<Record<FieldSection, string>> {
  const raw = profile.resumes[lang]?.text ?? '';
  const out: Partial<Record<FieldSection, string>> = {};
  if (!raw) return out;
  const text = foldText(raw);
  const fields = profile.fields.filter((f) => f.lang === lang || f.lang === 'shared');
  const spans = fields.flatMap((field) => valueSpans(text.s, foldText(field.quote ?? '').s, foldText(field.value).s).map(([s, e, q]) => ({ field, s, e, q })));
  const seen = new Map<string, number>();
  for (const span of spans) seen.set(span.field.id, (seen.get(span.field.id) ?? 0) + 1);
  const anchors = spans.filter((span) => seen.get(span.field.id) === 1);
  for (const line of raw.matchAll(/[^\r\n]+/g)) {
    if (/^\s*[-•·*]\s/.test(line[0])) continue;
    const body = line[0].trim();
    if (!body || [...body].length > 30 || /\p{N}/u.test(body.replace(/^[（(]?\d{1,2}[.、．)）]\s*/u, '').replace(/[（(]\s*\d{4}[\d\s.\-–—~至年月今]*[）)]$/u, '')) || /[。．.，,；;]$/u.test(body) || /[:：]\s*\S/u.test(body)) continue;
    const lineStart = line.index + line[0].indexOf(body);
    const la = foldedIndex(text, lineStart);
    const lb = foldedIndex(text, lineStart + body.length);
    const next = spans.filter((span) => span.s >= lb).sort((x, y) => x.s - y.s)[0];
    if (!next || next.field.section === 'basic' || out[next.field.section] !== undefined) continue;
    const prev = anchors.filter((span) => span.s < lb).sort((x, y) => y.s - x.s)[0];
    if (prev?.field.section === next.field.section) continue;
    if (/[\p{L}\p{N}]/u.test(text.s.slice(lb, Math.max(lb, next.q)))) continue;
    if (spans.some((span) => span.s < lb && span.e > la)) continue;
    out[next.field.section] = body.replace(/[:：]$/u, '').trim();
  }
  return out;
}

/** 原字符串里的位置 pos，换成压缩后的位置：第一个来自 pos 或它之后的字符 */
function foldedIndex(f: Folded, pos: number): number {
  let lo = 0;
  let hi = f.at.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (f.at[mid]! < pos) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/**
 * 位置说明，例如「教育经历，北岭大学，硕士」「实习经历，青禾数据」「专业技能」。
 * 经历的名字取同一段里的 school + degree / company / name，用简历那种语言的原文。
 */
export function changeSpotLabel(profile: Pick<Profile, 'fields'>, lang: Lang, spot: Pick<ChangeSpot, 'section' | 'index'>): string {
  const value = (key: string) => profile.fields.find((f) => f.section === spot.section && f.index === spot.index && f.key === key && (f.lang === lang || f.lang === 'shared'))?.value ?? '';
  const name = spot.section === 'education' ? [value('school'), value('degree')].filter(Boolean).join('，')
    : spot.section === 'experience' ? value('company')
    : spot.section === 'project' ? value('name')
    : '';
  return [FIELD_SECTION_LABELS[spot.section], name].filter(Boolean).join('，');
}

/**
 * 一条改动在简历上的位置说明，侧边栏和管理页都用这一个函数。
 * 落在字段上的同 changeSpotLabel；落在行上的：「教育经历这一段的标题」「实习经历，青禾数据 之后的一行」「简历开头」。
 * 简历上找不到这条改动时返回 null。
 */
export function changeLocationLabel(profile: Pick<Profile, 'fields'>, lang: Lang, map: ChangeMap, changeId: string): string | null {
  const spot = map.spots[changeId];
  if (spot) return changeSpotLabel(profile, lang, spot);
  const place = map.lines.find((line) => line.spots.some((item) => item.changeId === changeId))?.place;
  if (!place) return null;
  if (place.kind === 'heading') return `${FIELD_SECTION_LABELS[place.section]}这一段的标题`;
  if (place.kind === 'after') return `${changeSpotLabel(profile, lang, place)} 之后的一行`;
  return '简历开头';
}

/**
 * 把一个字段的 value 按改动切成几段，界面逐段画：changeId 为 null 的照原样，有 changeId 的画成修订（划掉原句 + 改后句）。
 * spots 只传落在这个字段上的；互相重叠的，后面那条跳过（不会出现在正常清单里）。
 */
export function fieldSegments(value: string, spots: readonly Pick<ChangeSpot, 'changeId' | 'start' | 'end'>[]): { text: string; changeId: string | null }[] {
  const out: { text: string; changeId: string | null }[] = [];
  let at = 0;
  for (const spot of [...spots].sort((a, b) => a.start - b.start)) {
    if (spot.start < at || spot.end > value.length) continue;
    if (spot.start > at) out.push({ text: value.slice(at, spot.start), changeId: null });
    out.push({ text: value.slice(spot.start, spot.end), changeId: spot.changeId });
    at = spot.end;
  }
  if (at < value.length) out.push({ text: value.slice(at), changeId: null });
  return out;
}
