const HTML_TOKEN = /<\/?([a-z][a-z0-9]*)\b[^>]*>|[^<]+/gu;
const LINE_BOUNDARY = /^(?:br|p|h[1-6]|td|th)$/u;
const TEXT_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>' };
const BOLD_LABEL = /^\s*\p{L}[\p{L}\p{N} ]{0,10}[\p{L}\p{N}]\s*[:：]/u;
const LEADING_COLON = /^\s*[:：]/u;

interface TextRun {
  text: string;
  bold: boolean;
}

export function docxHtmlToText(html: string): string {
  const lines: string[] = [];
  let runs: TextRun[] = [];
  let boldDepth = 0;
  let listDepth = 0;
  let listStart = false;
  let paragraph = false;

  const writeLine = (line: string) => {
    const text = line.replace(/\s+/gu, ' ').trim();
    if (!text) return;
    lines.push(listStart && !text.startsWith('- ') ? '- ' + text : text);
    listStart = false;
  };

  const flush = () => {
    let line = '';
    runs.forEach((run, index) => {
      if (paragraph && listDepth === 0 && run.bold && line.trim()) {
        const colon = runs[index + 1]?.text.match(LEADING_COLON)?.[0] ?? '';
        if (BOLD_LABEL.test(run.text + colon)) {
          writeLine(line);
          line = '';
        }
      }
      line += run.text;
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
  return lines.join('\n');
}
