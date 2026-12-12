import { analyzeText, MIN_SAMPLE_UNITS, type Lang, type PageLang } from '../contracts';

/** Clear body text takes precedence over missing or inaccurate html lang. */
export function detectPageLang(doc: Document): PageLang {
  const declared = doc.documentElement.lang.trim().toLowerCase().split('-')[0];
  const htmlLang: Lang | undefined = declared === 'zh' || declared === 'en' ? declared : undefined;
  const body = doc.body?.cloneNode(true) as HTMLElement | undefined;
  body?.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());
  return analyzeText(body?.textContent ?? '').language ?? {
    lang: htmlLang ?? 'en', confidence: 'low',
  };
}

/** The selected JD decides its language; very short selections use page context. */
export function detectSelectionLang(text: string, doc: Document): PageLang {
  const analysis = analyzeText(text);
  return analysis.units >= MIN_SAMPLE_UNITS && analysis.language
    ? analysis.language
    : detectPageLang(doc);
}

/** Preserve line boundaries while collapsing horizontal whitespace in selected text. */
export function getSelectionText(win: Window): string {
  return (win.getSelection()?.toString() ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\r\n]+/g, ' ')
    .trim();
}
