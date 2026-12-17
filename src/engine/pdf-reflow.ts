import type { TextItem, TextMarkedContent } from 'pdfjs-dist/types/src/display/api';

type Item = Pick<TextItem, 'str' | 'transform' | 'width' | 'height' | 'hasEOL'>;

interface Bounds {
  left: number;
  right: number;
  baseline: number;
  size: number;
}

interface Line {
  text: string;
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
  let line: Line = { text: '', columnGap: false };
  const flush = () => {
    lines.push(line);
    line = { text: '', columnGap: false };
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
    line.text += item.str;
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

function joinText(previous: string, next: string): string {
  const end = previous.trimEnd();
  const start = next.trimStart();
  const hadSpace = end.length !== previous.length || start.length !== next.length;
  const cjk = CJK_BOUNDARY.test(end.match(/.$/u)?.[0] ?? '')
    || CJK_BOUNDARY.test(start.match(/^./u)?.[0] ?? '');
  return end + (hadSpace || !cjk ? ' ' : '') + start;
}

export function reflowPdfPage(
  items: readonly (Item | TextMarkedContent)[],
  page: Pick<Bounds, 'left' | 'right'>,
): string {
  const lines = collectLines(items);
  const textLeft = lines.reduce((left, line) => Math.min(left, line.bounds?.left ?? Infinity), Infinity);
  const measuredRight = measureRightEdge(lines);
  const rightEdge = {
    x: measuredRight ?? page.right - (textLeft - page.left),
    measured: measuredRight !== undefined,
  };
  const paragraphs: string[] = [];
  let previous: Line | undefined;
  let bulletStart: Line | undefined;
  for (const line of lines) {
    line.text = line.text.replace(HAN_SPACING, (spaced) => spaced.replaceAll(' ', ''));
    const text = line.text.replace(line.bulletBody ? /^\s*\S\s+/u : BULLET, '- ');
    if (previous && isContinuation(previous, line, rightEdge, bulletStart)) {
      paragraphs[paragraphs.length - 1] = joinText(paragraphs.at(-1)!, text);
    } else {
      paragraphs.push(text);
      bulletStart = line.bulletBody ? line : undefined;
    }
    previous = line;
  }
  return paragraphs.join('\n').trim();
}
