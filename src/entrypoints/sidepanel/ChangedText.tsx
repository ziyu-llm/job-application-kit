/** 只用于显示新增文字，不改变生成句子、引用或检查结果。 */
const TOKEN = /【填[:：][^】]*】|[A-Za-z0-9_.+#/&%'-]+|\s+|[\s\S]/gu;
type Run = { text: string; kind: 'same' | 'new' | 'fill' };
export function changedRuns(before: string, after: string): Run[] {
  const a = before.match(TOKEN) ?? []; const b = after.match(TOKEN) ?? [];
  const runs: Run[] = [];
  function push(text: string, added: boolean) {
    const kind = /^【填[:：]/.test(text) ? 'fill' : added ? 'new' : 'same';
    const last = runs.at(-1);
    if (last?.kind === kind && kind !== 'fill') last.text += text; else runs.push({ text, kind });
  }
  // 超长段落只比较共同的前后缀，避免显示差异占用大量内存。
  if (a.length * b.length > 250_000) {
    let start = 0; while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let end = 0; while (end < a.length - start && end < b.length - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
    b.forEach((text, i) => push(text, i >= start && i < b.length - end));
    return runs;
  }
  const lengths = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lengths[i]![j] = a[i] === b[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
  let i = 0; let j = 0;
  while (j < b.length) {
    if (i < a.length && a[i] === b[j]) { push(b[j++]!, false); i++; }
    else if (i < a.length && lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++;
    else push(b[j++]!, true);
  }
  return runs;
}
export function HighlightText({ text }: { text: string }) {
  return <>{text.split(/(【填[:：][^】]*】)/g).map((part, i) => /^【填[:：]/.test(part) ? <mark key={i}>{part}</mark> : part)}</>;
}
export function ChangedText({ before, text }: { before: string; text: string }) {
  return <>{changedRuns(before, text).map((run, i) => run.kind === 'fill' ? <mark key={i}>{run.text}</mark> : run.kind === 'new' && run.text.trim() ? <ins key={i}>{run.text}</ins> : run.text)}</>;
}
