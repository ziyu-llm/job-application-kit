// PDF 里哪些字是加粗的（2026-12-17，任务单 21）：位置和加粗照原简历读，外观仍用插件模板。
// 两种加粗都要认：字体本身是粗体（名字里带 Bold、Black、Heavy、Semibold），
// 和 Word 给没有粗体的字体（宋体）加粗时用的「描边」画法（画法 2：填满再描一圈边）。
// 文字层（getTextContent）只给字和位置，不带画法，所以从绘制指令里按先后对上去。
import { OPS } from 'pdfjs-dist';

/** 字体名里表示粗体的叫法；LaTeX 的粗体叫 CMBX10、SFBX1000、ECBX1200 这类（bx = bold extended） */
const BOLD_NAME = /bold|black|heavy|semibold|demibold|demi\b|extrabold|ultrabold|w[6-9]\b|^[a-z]{0,4}bx\d+$|^cmb\d+$/i;

/** 中文简历常用黑体当粗体（LaTeX ctex 在 Windows 上是 SimHei，billryan 模板是 Adobe Heiti）；这页正文有宋体、楷体、仿宋时，黑体的字才算加粗 */
const HEI = /hei|黑/i;
const SONG = /song|simsun|kai|fangsong|mincho|宋|楷|仿宋/i;

export interface DrawnText {
  fnArray: readonly number[];
  argsArray: readonly unknown[];
}
type Glyph = { unicode?: string } | number | null;

/** 绘制指令里画出来的每个字（不含空白）和它是不是加粗，按画的先后 */
export function drawnChars(ops: DrawnText, fontName: (ref: string) => string | undefined): { ch: string; bold: boolean }[] {
  const out: { ch: string; bold: boolean }[] = [];
  let font = ''; let mode = 0; const named = new Map<string, boolean>();
  const nameOf = (ref: string) => (fontName(ref) ?? '').replace(/^[A-Z]{6}\+/, '');
  const songBody = ops.fnArray.some((fn, i) => fn === OPS.setFont && SONG.test(nameOf(String((ops.argsArray[i] as unknown[] | null)?.[0] ?? ''))));
  const boldFont = (ref: string) => { if (!named.has(ref)) { const n = nameOf(ref); named.set(ref, BOLD_NAME.test(n) || (songBody && HEI.test(n) && !SONG.test(n))); } return named.get(ref)!; };
  // 画法存在「保存 / 恢复」里，恢复时要退回去
  const saved: number[] = [];
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i] as unknown[] | null;
    if (fn === OPS.save) saved.push(mode);
    else if (fn === OPS.restore) mode = saved.pop() ?? 0;
    else if (fn === OPS.setFont) font = String(args?.[0] ?? '');
    else if (fn === OPS.setTextRenderingMode) mode = Number(args?.[0] ?? 0);
    else if (fn === OPS.showText || fn === OPS.showSpacedText || fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
      const glyphs = (args?.find((a) => Array.isArray(a)) ?? []) as Glyph[];
      const bold = boldFont(font) || mode === 2 || mode === 6;
      for (const g of glyphs) {
        if (!g || typeof g === 'number') continue;
        for (const ch of g.unicode ?? '') if (ch.trim()) out.push({ ch, bold });
      }
    }
  });
  return out;
}

/**
 * 文字层的每个字是不是加粗：按先后和画出来的字对上（文字层把连字拆开、个别字换了写法时跳过对不上的，往后最多找 8 个）。
 * 返回和 items 一一对应，每项是 str 里每个字（按 UTF-16 位置）是不是加粗。
 */
export function boldOfItems(items: readonly { str?: string }[], drawn: readonly { ch: string; bold: boolean }[]): (boolean[] | undefined)[] {
  let at = 0;
  return items.map((item) => {
    const str = item.str; if (typeof str !== 'string') return undefined;
    const flags: boolean[] = new Array<boolean>(str.length).fill(false);
    for (let i = 0; i < str.length; i++) {
      const ch = str[i]!; if (!ch.trim()) continue;
      for (let k = at; k < Math.min(drawn.length, at + 8); k++) if (drawn[k]!.ch === ch) { flags[i] = drawn[k]!.bold; at = k + 1; break; }
    }
    // 空格跟着两边：两边都粗它才粗
    for (let i = 0; i < flags.length; i++) if (!str[i]!.trim()) { const next = [...str.slice(i + 1)].findIndex((c) => !!c.trim()); flags[i] = !!flags[i - 1] && next >= 0 && !!flags[i + 1 + next]; }
    return flags;
  });
}
