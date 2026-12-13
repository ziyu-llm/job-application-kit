// 改简历的出处：只显示真能在原文里找到的，免得给出一条假出处（ADR 0007）。侧边栏和管理页共用。
import type { Citation, Source } from '../contracts';
import { containsQuote } from './normalize';

export function foundCitations(citations: readonly Citation[], sources: ReadonlyMap<string, Source>): { source: Source; quote: string }[] {
  return citations.flatMap(({ sourceId, quote }) => {
    const source = sources.get(sourceId);
    return source && containsQuote(source.text, quote) ? [{ source, quote }] : [];
  });
}
