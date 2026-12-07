// 开放题的字数限制从哪来（第 2 轮收尾，2026-11-21 产品负责人定）：用户不手填，跟着网申框走。
// 网申框的 maxlength > 框的标题里写的（「200 字以内」「max 300 words」）> 框里的灰字 > 不限。
// 手动添加的开放题：parseLimitText(题目)。
import { type AnswerLimit, countChars } from './company';
import type { FocusedField } from './messages';

const NUM = String.raw`(\d{1,3}(?:,\d{3})+|\d+)`;
const UNIT_EN = String.raw`(words?|characters?|chars?)`;

/** 顺序有讲究：范围写法放最前，取上限那个数 */
const PATTERNS: { re: RegExp; num: number; unit: number | 'chars' }[] = [
  // 中文
  { re: new RegExp(`${NUM}\\s*[-–—~～至到]\\s*${NUM}\\s*个?字`), num: 2, unit: 'chars' },
  { re: new RegExp(`${NUM}\\s*个?字符?\\s*(?:以内|之内|以下|内)`), num: 1, unit: 'chars' },
  { re: new RegExp(`(?:不超过|不多于|不得超过|不超出|不要超过|少于|限|最多|至多|上限|限制)\\s*[:：为]?\\s*${NUM}\\s*个?字`), num: 1, unit: 'chars' },
  { re: new RegExp(`[（(]\\s*${NUM}\\s*个?字\\s*[)）]`), num: 1, unit: 'chars' },
  { re: new RegExp(`字数\\s*(?:不超过|不多于|限制|上限|要求|限)?\\s*[:：为在]?\\s*${NUM}`), num: 1, unit: 'chars' },
  // 英文
  { re: new RegExp(`${NUM}\\s*(?:-|–|—|~|to)\\s*${NUM}\\s*${UNIT_EN}`, 'i'), num: 2, unit: 3 },
  { re: new RegExp(`(?:max(?:imum)?|up to|no more than|not (?:to )?exceed(?:ing)?|limit(?:ed)?(?: of| to)?|within|under|less than|fewer than|at most)\\s*:?\\s*(?:of\\s*)?${NUM}\\s*${UNIT_EN}`, 'i'), num: 1, unit: 2 },
  { re: new RegExp(`${NUM}\\s*${UNIT_EN}\\s*(?:max(?:imum)?|or less|or fewer|limit|at most)`, 'i'), num: 1, unit: 2 },
  { re: new RegExp(`\\(\\s*${NUM}\\s*${UNIT_EN}\\s*\\)`, 'i'), num: 1, unit: 2 },
];

/** 从题目文字里读字数限制。只认明确是上限的写法；「500 字左右」这种不算，返回 null */
export function parseLimitText(text: string): AnswerLimit | null {
  for (const p of PATTERNS) {
    const m = p.re.exec(text);
    if (!m) continue;
    const max = Number(m[p.num]!.replace(/,/g, ''));
    if (!Number.isFinite(max) || max <= 0) continue;
    const unit = p.unit === 'chars' ? 'chars' : /^w/i.test(m[p.unit]!) ? 'words' : 'chars';
    return { max, unit };
  }
  return null;
}

/** 网申框的字数限制：maxlength（按字符）优先，其次框标题，再其次框里的灰字 */
export function limitFromField(field: Pick<FocusedField, 'maxLength' | 'label' | 'placeholder'>): AnswerLimit | null {
  if (field.maxLength !== null && field.maxLength > 0) return { max: field.maxLength, unit: 'chars' };
  return parseLimitText(field.label) ?? parseLimitText(field.placeholder);
}

/** 英文单词数：按空白分开 */
export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function countByUnit(text: string, unit: AnswerLimit['unit']): number {
  return unit === 'words' ? countWords(text) : countChars(text);
}

/** 超了几个（按限制的单位）；不限或没超时是 0 */
export function limitOverBy(text: string, limit: AnswerLimit | null): number {
  if (!limit) return 0;
  return Math.max(0, countByUnit(text, limit.unit) - limit.max);
}
