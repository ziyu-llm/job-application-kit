import type { TextItem, TextMarkedContent } from 'pdfjs-dist/types/src/display/api';

type Item = Pick<TextItem, 'str' | 'transform' | 'width' | 'height' | 'hasEOL'> & { /** str 里每个字是不是加粗（pdf-bold.ts） */ bold?: readonly boolean[] };

/** 读出来的一行：字、靠右放的那一截（原文里靠右对齐的时间、地点）、加粗的几段字（任务单 21） */
export interface MarkedLine { text: string; right?: string; bold: string[] }

interface Bounds {
  left: number;
  right: number;
  baseline: number;
  size: number;
}

interface Line {
  text: string;
  /** text 里每个字是不是加粗 */
  flags: boolean[];
  /** 每块字从 text 的第几个字开始、左右边在哪 */
  segs: { from: number; left: number; right: number; size: number }[];
  bounds?: Bounds;
  bulletBody?: Bounds;
  columnGap: boolean;
}

interface RightEdge {
  x: number;
  measured: boolean;
}

const BULLET = /^\s*[•●▪■◆\uF0B7\uF06C\uF0A7]\s*/u;
const ISOLATED_MARKER = /^\s*[^\p{L}\p{N}\p{Script=Han}\p{Ps}\p{Pe}\s]\s*$/u;
const DASH = /^\s*-(?:\s|$)/u;
const HAN_SPACING = /(?<!\p{Script=Han})\p{Script=Han}(?: \p{Script=Han})+(?!\p{Script=Han})(?: (?=[，。！？；：、]))?/gu;
const CJK_BOUNDARY = /[\p{Script=Han}，。！？；：、（）【】《》]/u;
const PARAGRAPH_END = /[。！？；.!?;]$/u;
const SECTION_HEADING = /^(?:教育(?:背景|经历)|实习经历|工作经历|项目经历|专业技能|获奖情况|(?:work )?experience|education|projects|(?:technical )?skills|awards|summary)$/iu;
const FIELD_LABEL = /^\s*\p{L}[\p{L}\p{N} ]{0,10}[\p{L}\p{N}][ \t]*[:：](?!\/\/)/u;
const FIELD_SEPARATOR = /\s[|｜]\s/u;
const RIGHT_EDGE_CLUSTER_PT = 0.5;

function itemBounds(item: Item): Bounds | undefined {
  const [, rotation, , height, left, baseline] = item.transform;
  const size = Math.abs(height) || item.height;
  const right = left + item.width;
  if (!item.str.trim() || ![left, right, baseline, size].every(Number.isFinite)
    || size <= 0 || Math.abs(rotation) > size * 0.05) return;
  return { left, right, baseline, size };
}

function collectLines(items: readonly (Item | TextMarkedContent)[]): Line[] {
  const lines: Line[] = [];
  let line: Line = { text: '', flags: [], segs: [], columnGap: false };
  const flush = () => {
    lines.push(line);
    line = { text: '', flags: [], segs: [], columnGap: false };
  };

  for (const item of items) {
    if (!('str' in item)) continue;
    const bounds = itemBounds(item);
    if (bounds && line.bounds
      && Math.abs(bounds.baseline - line.bounds.baseline) > Math.min(bounds.size, line.bounds.size) * 0.25) {
      flush();
    }
    if (bounds) {
      const previous = line.bounds;
      if (previous) {
        const startsBulletBody = ISOLATED_MARKER.test(line.text)
          && (/\s$/u.test(line.text) || /^\s/u.test(item.str));
        if (startsBulletBody) line.bulletBody = bounds;
        else if (bounds.left - previous.right > 3 * Math.max(previous.size, bounds.size)) line.columnGap = true;
        line.bounds = {
          left: Math.min(previous.left, bounds.left),
          right: Math.max(previous.right, bounds.right),
          baseline: previous.baseline,
          size: Math.max(previous.size, bounds.size),
        };
      } else line.bounds = bounds;
    }
    if (bounds) line.segs.push({ from: line.text.length + (item.str.length - item.str.trimStart().length), left: bounds.left, right: bounds.right, size: bounds.size });
    line.text += item.str;
    line.flags.push(...Array.from(item.str, (_, i) => !!item.bold?.[i]));
    if (item.hasEOL) flush();
  }
  if (line.text) flush();
  return lines;
}

function measureRightEdge(lines: readonly Line[]): number | undefined {
  let rightmost = -Infinity;
  let secondRightmost = -Infinity;
  for (const { text, bounds, columnGap } of lines) {
    if (!bounds || columnGap || FIELD_SEPARATOR.test(text)) continue;
    if (bounds.right > rightmost) {
      secondRightmost = rightmost;
      rightmost = bounds.right;
    } else {
      secondRightmost = Math.max(secondRightmost, bounds.right);
    }
  }
  return rightmost - secondRightmost <= RIGHT_EDGE_CLUSTER_PT ? rightmost : undefined;
}

/**
 * 下一行开头那个词（中文是一个字）大约多宽：按这一行的宽度和字数平均。
 * 左对齐、右边参差的段落，上一行右边剩的地方放不下这个词，才是排版时自动折的行（2026-12-17，公开简历的简介被切成好几段）。
 */
function firstWordWidth(line: Line): number {
  const text = line.text.trim(); const word = /^\p{Script=Han}|^[^\s\p{Script=Han}]+/u.exec(text)?.[0] ?? '';
  return line.bounds && text ? ((line.bounds.right - line.bounds.left) * [...word].length) / [...text].length : 0;
}

function isContinuation(previous: Line, next: Line, rightEdge: RightEdge, bulletStart?: Line): boolean {
  const from = previous.bounds;
  const to = next.bounds;
  if (!from || !to || previous.columnGap || next.columnGap) return false;
  const body = previous.bulletBody ?? from;
  const leading = (body.baseline - to.baseline) / body.size;
  const indent = (to.left - from.left) / body.size;
  const sizeRatio = to.size / body.size;
  const aligned = previous.bulletBody
    ? Math.abs(to.left - body.left) <= 0.35 * body.size || Math.abs(indent) <= 0.35
    : indent >= -0.35 && indent <= 1.75;
  const anchor = bulletStart?.bulletBody;
  const marker = bulletStart?.bounds;
  const followsHangingIndent = anchor && marker
    && anchor.left - marker.left >= 0.5 * anchor.size
    && Math.abs(to.left - anchor.left) <= 0.35 * anchor.size
    && (previous === bulletStart || Math.abs(from.left - anchor.left) <= 0.35 * anchor.size);
  const flushLeftDash = DASH.test(previous.text) && indent < 0.35;
  const rightGap = rightEdge.x - from.right;
  const reachesEdge = flushLeftDash
    ? Math.abs(rightGap) <= (rightEdge.measured ? 0.5 : 0.06) * body.size
    : (rightGap <= 2 * body.size && (!rightEdge.measured || rightGap >= -2 * body.size))
      || (rightGap > 0 && rightGap < firstWordWidth(next) + 0.3 * body.size);
  return reachesEdge
    && leading >= 0.85 && leading <= 1.8
    && sizeRatio >= 0.9 && sizeRatio <= 1.1
    && aligned
    && !next.bulletBody && !DASH.test(next.text) && !BULLET.test(next.text) && !FIELD_LABEL.test(next.text)
    && (followsHangingIndent || !PARAGRAPH_END.test(previous.text.trimEnd()))
    && !SECTION_HEADING.test(previous.text.trim())
    && !SECTION_HEADING.test(next.text.trim());
}

/** 换字（去掉空格、换圆点）时，加粗记号跟着字走 */
interface Marked { text: string; flags: boolean[] }
function replaceKept(line: Marked, pattern: RegExp, replace: (match: string) => string): Marked {
  const out: Marked = { text: '', flags: [] }; let from = 0;
  const global = pattern.global ? pattern : new RegExp(pattern.source, pattern.flags + 'g');
  for (const m of line.text.matchAll(global)) {
    out.text += line.text.slice(from, m.index); out.flags.push(...line.flags.slice(from, m.index));
    const to = replace(m[0]); const kept = m[0].replaceAll(' ', '') === to;
    out.text += to;
    if (kept) [...m[0]].forEach((ch, k) => { if (ch !== ' ') out.flags.push(line.flags[m.index + k]!); });
    else out.flags.push(...Array.from(to, () => false));
    from = m.index + m[0].length;
    if (!pattern.global) break;
  }
  out.text += line.text.slice(from); out.flags.push(...line.flags.slice(from));
  return out;
}

function joinMarked(previous: Marked, next: Marked): Marked {
  const end = previous.text.trimEnd();
  const start = next.text.trimStart();
  const hadSpace = end.length !== previous.text.length || start.length !== next.text.length;
  const cjk = CJK_BOUNDARY.test(end.match(/.$/u)?.[0] ?? '')
    || CJK_BOUNDARY.test(start.match(/^./u)?.[0] ?? '');
  // 行尾「minute-」、下一行「level」：复合词折在连字符后面，接成「minute-level」；下一行是 and / or / to 开头的是省略式写法（「client- and」），留空格
  const compound = /\p{L}-$/u.test(end) && /^\p{Ll}/u.test(start) && !/^(?:and|or|nor|to)\b/u.test(start);
  const gap = compound ? '' : hadSpace || !cjk ? ' ' : '';
  const skipped = next.text.length - start.length;
  const flags = [...previous.flags.slice(0, end.length), ...(gap ? [!!previous.flags[end.length - 1] && !!next.flags[skipped]] : []), ...next.flags.slice(skipped)];
  return { text: end + gap + start, flags };
}

/** 加粗的几段：连着加粗的字，去掉两头空白；只有标点的不算 */
function boldRuns({ text, flags }: Marked): string[] {
  const out: string[] = []; let run = '';
  // 空格跟着两边走：前后的字都加粗，空格也算在里面（「Data Tools:」中间的空格常常是单独一块读出来的）
  const on = (i: number) => {
    if (flags[i]) return true; if (text[i]!.trim()) return false;
    let a = i - 1; while (a >= 0 && !text[a]!.trim()) a--; let b = i + 1; while (b < text.length && !text[b]!.trim()) b++;
    return a >= 0 && b < text.length && !!flags[a] && !!flags[b];
  };
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && on(i)) { run += text[i]; continue; }
    if (run.trim() && /[\p{L}\p{N}]/u.test(run)) out.push(run.trim());
    run = '';
  }
  return out;
}

/**
 * 这一行靠右放的那一截：前面隔着一大段空白（两个字以上），右边贴着正文的右边界。
 * 例如「Lakeshore Polytechnic ⟶ Duluth, MN」「Northfield Grain Co. | Analytics Intern ⟶ Fargo, ND | 06/2023-09/2023」。
 */
function rightPart(line: Line, rightEdge: RightEdge): number | undefined {
  if (!line.bounds || line.segs.length < 2) return;
  if (Math.abs(rightEdge.x - line.bounds.right) > 1.5 * line.bounds.size) return;
  let best: number | undefined; let widest = 0;
  for (let k = 1; k < line.segs.length; k++) {
    const gap = line.segs[k]!.left - Math.max(...line.segs.slice(0, k).map((x) => x.right));
    if (gap > 2 * line.segs[k]!.size && gap > widest) { widest = gap; best = line.segs[k]!.from; }
  }
  return best;
}

/** 一页读成一行一行，每行带着靠右的那一截和加粗的字（任务单 21） */
export function reflowPdfPageMarked(
  items: readonly (Item | TextMarkedContent)[],
  page: Pick<Bounds, 'left' | 'right'>,
): MarkedLine[] {
  const lines = collectLines(items);
  const textLeft = lines.reduce((left, line) => Math.min(left, line.bounds?.left ?? Infinity), Infinity);
  const measuredRight = measureRightEdge(lines);
  const rightEdge = {
    x: measuredRight ?? page.right - (textLeft - page.left),
    measured: measuredRight !== undefined,
  };
  const paragraphs: (Marked & { tail?: string; rows: number })[] = [];
  let previous: Line | undefined;
  let bulletStart: Line | undefined;
  for (const line of lines) {
    const split = rightPart(line, rightEdge);
    // 靠右那一截单独去空格，最后整行末尾正好是它才算
    const tail = split === undefined ? undefined : line.text.slice(split).replace(HAN_SPACING, (m) => m.replaceAll(' ', '')).trim();
    const spaced = replaceKept({ text: line.text, flags: line.flags }, HAN_SPACING, (m) => m.replaceAll(' ', ''));
    line.text = spaced.text;
    const text = replaceKept(spaced, line.bulletBody ? /^\s*\S\s+/u : BULLET, () => '- ');
    if (previous && isContinuation(previous, line, rightEdge, bulletStart)) {
      const last = paragraphs.at(-1)!;
      Object.assign(last, joinMarked(last, text), { rows: last.rows + 1 });
    } else {
      paragraphs.push({ ...text, ...(tail ? { tail } : {}), rows: 1 });
      bulletStart = line.bulletBody ? line : undefined;
    }
    previous = line;
  }
  return paragraphs.map((p) => {
    const body = p.text.trimEnd(); const right = p.rows === 1 && p.tail && body.endsWith(p.tail) && body.slice(0, -p.tail.length).trim() ? p.tail : '';
    return { text: p.text, ...(right ? { right } : {}), bold: boldRuns(p) };
  });
}

export function reflowPdfPage(
  items: readonly (Item | TextMarkedContent)[],
  page: Pick<Bounds, 'left' | 'right'>,
): string {
  return reflowPdfPageMarked(items, page).map((p) => p.text).join('\n').trim();
}
