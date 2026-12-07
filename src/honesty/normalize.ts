// 比较前统一文字：部首字形、全角 / 半角、大小写、引号、破折号，去掉所有空白。
import { PLACEHOLDER_PATTERN } from '../contracts';
import { foldCjkRadicals } from './cjk-radicals';

export function normalize(s: string): string {
  return foldCjkRadicals(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[“”„«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, '');
}

/** quote 是否逐字出现在原文里（统一后比较） */
export function containsQuote(sourceText: string, quote: string): boolean {
  const q = normalize(quote);
  return q.length > 0 && normalize(sourceText).includes(q);
}

/**
 * 在原文里找到 quote 对应的那一段，返回原文的起止位置（统一写法后比较，和 containsQuote 一致）。
 * 用途：改动清单的 before 要换成原文里一字不差的那段，才能拼出改好后的全文。找不到返回 null。
 */
export function findQuoteSpan(sourceText: string, quote: string): { start: number; end: number } | null {
  const q = normalize(quote);
  if (!q) return null;
  // 逐个字符统一写法，记下统一后每个字符来自原文的哪个位置
  let norm = '';
  const from: number[] = [];
  let i = 0;
  for (const ch of sourceText) {
    const n = normalize(ch);
    for (let k = 0; k < n.length; k++) from.push(i);
    norm += n;
    i += ch.length;
  }
  const at = norm.indexOf(q);
  if (at < 0) return null;
  const start = from[at]!;
  const lastFrom = from[at + q.length - 1]!;
  const end = lastFrom + Array.from(sourceText.slice(lastFrom))[0]!.length;
  return { start, end };
}

/** 去掉【填：……】留空，留空里的字不参与规则检查 */
export function stripPlaceholders(text: string): string {
  return text.replace(PLACEHOLDER_PATTERN, ' ');
}
