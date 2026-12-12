// 一段文字是中文还是英文。网页选中的、粘贴的面经、「新岗位」里收的岗位描述都用这一套，同一份文字从哪收都一样。
import type { Lang } from './common';
import type { PageLang } from './messages';

const SAMPLE_LENGTH = 4_000;
// Chinese job descriptions commonly contain English technology names.
const CHINESE_RATIO_THRESHOLD = 0.2;

// A sample needs at least 20 language units (one Han character or one non-Han word).
// With a 20% decision threshold, <=10% Han is clearly English and >=40% clearly
// Chinese. The middle band stays low-confidence even when html lang agrees.
export const MIN_SAMPLE_UNITS = 20;
const CLEAR_ENGLISH_RATIO = 0.1;
const CLEAR_CHINESE_RATIO = 0.4;

export function analyzeText(text: string): { units: number; language?: PageLang } {
  const sample = text.trim().slice(0, SAMPLE_LENGTH);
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

/**
 * 没有网页可参考时用。够长的和网页选中的同一套判法；短句按词数算不准（「asked about SQL (窗口函数)」只有几个词），
 * 看汉字占「汉字 + 英文字母」有没有三成。一个字都没有当英文
 */
export function textLang(text: string): Lang {
  const { units, language } = analyzeText(text);
  if (language && units >= MIN_SAMPLE_UNITS) return language.lang;
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  return han > 0 && han / (han + latin) >= 0.3 ? 'zh' : 'en';
}
