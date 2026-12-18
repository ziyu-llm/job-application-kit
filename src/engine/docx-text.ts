const HTML_TOKEN = /<\/?([a-z][a-z0-9]*)\b[^>]*>|[^<]+/gu;
const LINE_BOUNDARY = /^(?:br|p|h[1-6]|td|th)$/u;
const TEXT_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>' };
const BOLD_LABEL = /^\s*\p{L}[\p{L}\p{N} ]{0,10}[\p{L}\p{N}]\s*[:：]/u;
const LEADING_COLON = /^\s*[:：]/u;

interface TextRun {
  text: string;
  bold: boolean;
}

import type { MarkedLine } from './pdf-reflow';

/** 一行里最后一个制表符后面这一截，在 Word 里通常是用右对齐制表位推到右边的（时间、地点）；太长的不算 */
const RIGHT_MAX = 40;

export function docxHtmlToText(html: string): string {
  return docxHtmlToLines(html).map((l) => l.text).join('\n');
}

/** Word 读成一行一行，每行带着靠右的那一截和加粗的字（任务单 21） */
export function docxHtmlToLines(html: string): MarkedLine[] {
  const lines: MarkedLine[] = [];
  let runs: TextRun[] = [];
  let boldDepth = 0;
  let listDepth = 0;
  let listStart = false;
  let paragraph = false;

  const squash = (x: string) => x.replace(/\s+/gu, ' ');
  const writeLine = (parts: TextRun[]) => {
    const raw = parts.map((p) => p.text).join('');
    const text = squash(raw).trim();
    if (!text) return;
    const tab = raw.trimEnd().lastIndexOf('\t'); const tail = tab >= 0 ? squash(raw.slice(tab + 1)).trim() : '';
    const right = tail && tail.length <= RIGHT_MAX && squash(raw.slice(0, tab)).trim() ? tail : undefined;
    const bold = parts.filter((p) => p.bold).map((p) => squash(p.text).trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));
    lines.push({ text: listStart && !text.startsWith('- ') ? '- ' + text : text, ...(right ? { right } : {}), bold });
    listStart = false;
  };

  const flush = () => {
    let line: TextRun[] = [];
    runs.forEach((run, index) => {
      if (paragraph && listDepth === 0 && run.bold && line.some((p) => p.text.trim())) {
        const colon = runs[index + 1]?.text.match(LEADING_COLON)?.[0] ?? '';
        if (BOLD_LABEL.test(run.text + colon)) {
          writeLine(line);
          line = [];
        }
      }
      line.push(run);
    });
    writeLine(line);
    runs = [];
  };

  for (const match of html.matchAll(HTML_TOKEN)) {
    const token = match[0]!;
    const tag = match[1];
    const closing = token.startsWith('</');
    if (!tag) {
      const text = token.replace(/&(amp|lt|gt);/gu, (_, entity: string) => TEXT_ENTITIES[entity]!);
      const bold = boldDepth > 0;
      const last = runs.at(-1);
      if (last?.bold === bold) last.text += text;
      else runs.push({ text, bold });
    } else if (tag === 'strong' || tag === 'b') {
      boldDepth += closing ? -1 : 1;
    } else if (tag === 'li') {
      flush();
      listDepth += closing ? -1 : 1;
      listStart = !closing;
    } else if (LINE_BOUNDARY.test(tag)) {
      flush();
      if (tag === 'p') paragraph = !closing;
    }
  }
  flush();
  return lines;
}
