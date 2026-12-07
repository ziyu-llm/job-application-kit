import type { Lang, PageLang } from '../contracts';

const BODY_SAMPLE_LENGTH = 4_000;
// Chinese job descriptions commonly contain English technology names.
const CHINESE_RATIO_THRESHOLD = 0.2;

// A sample needs at least 20 language units (one Han character or one non-Han word).
// With a 20% decision threshold, <=10% Han is clearly English and >=40% clearly
// Chinese. The middle band stays low-confidence even when html lang agrees.
const MIN_SAMPLE_UNITS = 20;
const CLEAR_ENGLISH_RATIO = 0.1;
const CLEAR_CHINESE_RATIO = 0.4;

function analyzeText(text: string): { units: number; language?: PageLang } {
  const sample = text.trim().slice(0, BODY_SAMPLE_LENGTH);
  const chinese = sample.match(/\p{Script=Han}/gu) ?? [];
  // Count long technology names once rather than once per letter.
  const words = sample.replace(/\p{Script=Han}/gu, ' ').match(/\p{Letter}+/gu) ?? [];
  const units = chinese.length + words.length;
  if (units === 0) return { units };
  const ratio = chinese.length / units;
  return {
    units,
    language: {
      lang: ratio >= CHINESE_RATIO_THRESHOLD ? 'zh' : 'en',
      confidence: units >= MIN_SAMPLE_UNITS &&
        (ratio <= CLEAR_ENGLISH_RATIO || ratio >= CLEAR_CHINESE_RATIO) ? 'high' : 'low',
    },
  };
}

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
