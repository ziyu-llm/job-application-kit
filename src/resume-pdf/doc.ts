// 拼好的简历（contracts/resume-doc.ts）→ 排版模板要的数据；找出印不出来的字。
import { boldSpans, entryBold, entryRows, lineLink, linkOf, spaced, type ComposedResume } from '../contracts';
import RANGES from './glyphs.json';

interface Text { text: string[]; url: string | null }
interface Seg { text: string; bold: boolean }
export interface TypstDoc {
  lang: string; name: string; heading: string[]; contact: Text[];
  sections: { title: string; items: ({ kind: 'entry'; /** 左边第一行开头那格（加粗）、第二格 */ a: string[]; b: string[]; /** 名称和职位之间印的，两边空格已经放好；没有是 null */ sep: string | null;
    /** 第二格另起一行 */ split: boolean; /** 第一格、第二格、分隔符加不加粗（contracts 的 entryBold，纸面也用它） */ bold: { a: boolean; b: boolean; sep: boolean };
    /** 右边第一行、第二行印的（时间、地点）：每项是几段字，bold 的加粗 */ r1: Seg[][]; r2: Seg[][] } | { kind: 'bullet' | 'text'; /** 一段一段的字，bold 的加粗（规则见 contracts 的 boldSpans，纸面也用它） */ segs: { text: string[]; bold: boolean }[]; url: string | null })[] }[];
}

/** 看不见的字符（零宽空格、方向控制符等）排不出来，也不该出现在简历里 */
const INVISIBLE = /[\p{Cc}\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u2064\uFEFF]/gu;
const clean = (text: string) => text.replace(/[\t\r\n]+/g, ' ').replace(INVISIBLE, '');

/** 这么长还没有空格的英文、网址，允许从中间换行 */
const LONG = /[^\s\u2E80-\u9FFF\uF900-\uFFEF]{40,}/gu;
function pieces(text: string): string[] {
  const out: string[] = []; let from = 0;
  for (const match of text.matchAll(LONG)) {
    const chars = [...match[0]];
    out.push(text.slice(from, match.index) + chars[0], ...chars.slice(1));
    from = match.index + match[0].length;
  }
  const rest = text.slice(from);
  if (!out.length) return rest ? [rest] : [];
  out[out.length - 1] += rest;
  return out;
}
export function typstDoc(resume: ComposedResume): TypstDoc {
  const put = (text: string) => pieces(clean(text));
  return {
    lang: resume.lang, name: clean(resume.name), heading: put(resume.name),
    contact: resume.contact.map((text) => ({ text: put(text), url: linkOf(clean(text)) })),
    sections: resume.sections.map(({ title, items }) => ({
      title,
      items: items.map((item) => {
        if (item.kind === 'entry') {
          const { first, second, split, right } = entryRows(item, resume.lang);
          // 地点和时间在同一行、原文中间有分隔符（「New York, NY | 01/2026-Present」）就照原文连起来
          const bold = entryBold(item, resume.lang);
          const side = (keys: readonly ('date' | 'place')[]) => {
            const v = keys.flatMap((k) => { const text = clean(item[k] ?? ''); return text ? [{ text, bold: bold[k] }] : []; });
            return v.length === 2 && item.rsep ? [[v[0]!, { text: spaced(item.rsep), bold: bold.rsep }, v[1]!]] : v.map((x) => [x]);
          };
          return { kind: item.kind, a: put(item[first]), b: put(item[second]), sep: item.sep && item.org && item.role ? spaced(item.sep) : null, split,
            bold: { a: bold[first], b: bold[second], sep: bold.sep }, r1: side(right[0]), r2: side(right[1]) };
        }
        const text = clean(item.text); const url = item.kind === 'text' ? lineLink(text) : null;
        const segs: { text: string[]; bold: boolean }[] = []; let at = 0;
        for (const [a, b] of boldSpans(text, item.bold)) { if (a > at) segs.push({ text: put(text.slice(at, a)), bold: false }); segs.push({ text: put(text.slice(a, b)), bold: true }); at = b; }
        if (at < text.length || !segs.length) segs.push({ text: put(text.slice(at)), bold: false });
        return { kind: item.kind, segs, url };
      }),
    })),
  };
}

const canPrint = (code: number) => {
  for (let i = 0; i < RANGES.length; i += 2) if (code >= RANGES[i]! && code < RANGES[i]! + RANGES[i + 1]!) return true;
  return false;
};
/** 字库里没有的字，按出现的先后，每个只列一次。表情符号按整个列，不拆开 */
export function missingGlyphs(resume: ComposedResume): string[] {
  const all = [resume.name, ...resume.contact, ...resume.sections.flatMap((s) => [s.title, ...s.items.flatMap((i) => (i.kind === 'entry' ? [i.org, i.sep ?? '', i.role, i.date, i.place ?? ''] : [i.text]))])].join('\n');
  const out = new Set<string>();
  for (const { segment } of new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(all)) {
    if ([...segment.replace(/[\t\r\n]+/g, '').replace(INVISIBLE, '')].some((char) => !canPrint(char.codePointAt(0)!))) out.add(segment);
  }
  return [...out];
}
