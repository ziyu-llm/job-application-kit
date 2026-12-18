// 认 PDF 里加粗的字（任务单 21）：字体本身是粗体，或者用「描边」画法给宋体加粗
import { OPS } from 'pdfjs-dist';
import { expect, it } from 'vitest';
import { boldOfItems, drawnChars } from './pdf-bold';

const glyphs = (text: string) => [...text].map((unicode) => ({ unicode }));
const fonts: Record<string, string> = { f1: 'ABCDEF+TimesNewRomanPS-BoldMT', f2: 'ABCDEF+TimesNewRomanPSMT', f3: 'ABCDEF+SimSun' };

it('粗体字体、描边画法都算加粗；保存后恢复，画法退回去', () => {
  const ops = {
    fnArray: [OPS.setFont, OPS.showText, OPS.setFont, OPS.showText, OPS.save, OPS.setFont, OPS.setTextRenderingMode, OPS.showText, OPS.restore, OPS.showText],
    argsArray: [['f1', 10], [glyphs('Ab')], ['f2', 10], [glyphs('cd')], null, ['f3', 10], [2], [glyphs('标题')], null, [glyphs('正文')]],
  };
  expect(drawnChars(ops, (ref) => fonts[ref]).map((c) => `${c.ch}${c.bold ? '*' : ''}`).join('')).toBe('A*b*cd标*题*正文');
});

it('文字层的字按先后对上画出来的字；空格两边都粗才算粗；对不上的字跳过', () => {
  const drawn = [...'AB标题正文'].map((ch, i) => ({ ch, bold: i < 4 }));
  expect(boldOfItems([{ str: 'A B' }, { str: '标题：' }, {}, { str: '正文' }], drawn)).toEqual([[true, true, true], [true, true, false], undefined, [false, false]]);
});

it('LaTeX 的粗体字体（CMBX10）也算加粗，斜体（CMTI10）不算', () => {
  const ops = { fnArray: [OPS.setFont, OPS.showText, OPS.setFont, OPS.showText], argsArray: [['a', 10], [glyphs('L')], ['b', 10], [glyphs('j')]] };
  const names: Record<string, string> = { a: 'UAQLQL+CMBX10', b: 'CRTFCD+CMTI10' };
  expect(drawnChars(ops, (ref) => names[ref]).map((c) => c.bold)).toEqual([true, false]);
});

// 2026-12-17 公开简历（LaTeX ctex、Word）：中文正文用宋体，加粗的字换成黑体（SimHei、Adobe Heiti），字体名里没有 Bold
it('正文是宋体、楷体时，黑体的字算加粗；整页都是黑体、雅黑的不算', () => {
  const show = (...pairs: [string, string][]) => ({ fnArray: pairs.flatMap(() => [OPS.setFont, OPS.showText]), argsArray: pairs.flatMap(([f, t]) => [[f, 10], [glyphs(t)]]) });
  const names: Record<string, string> = { s: 'KILAPC+SimSun', h: 'CTVNTO+SimHei', a: 'AAAAAA+AdobeHeitiStd-Regular', k: 'BBBBBB+AdobeSongStd-Light', y: 'CCCCCC+MicrosoftYaHei', t: 'DDDDDD+TimesNewRomanPSMT' };
  const marks = (ops: ReturnType<typeof show>) => drawnChars(ops, (ref) => names[ref]).map((c) => `${c.ch}${c.bold ? '*' : ''}`).join('');
  expect(marks(show(['h', '大学'], ['s', '课程'], ['t', 'A']))).toBe('大*学*课程A');
  expect(marks(show(['a', '项目'], ['k', '正文']))).toBe('项*目*正文');
  expect(marks(show(['h', '标题'], ['t', 'B'], ['y', '正文']))).toBe('标题B正文');
});
