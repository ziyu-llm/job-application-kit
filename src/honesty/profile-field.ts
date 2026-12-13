import type { ProfileField } from '../contracts';
import { containsQuote } from './normalize';

/** 拆出来的网申字段：值和引用都逐字在简历原文里才算数 */
export function fieldFoundInResume(field: ProfileField, resumeText: string): boolean {
  return containsQuote(resumeText, field.quote) && containsQuote(resumeText, field.value);
}
