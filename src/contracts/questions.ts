// 网申页上的开放题：哪些算，题目怎么对得上。网页那边扫（src/page/autofill.ts），浮窗里用
import type { AnswerLimit } from './job';
import { isPerJobQuestion, strictTargets } from './autofill';

/** 网页上的一道开放题 */
export interface PageQuestion { fieldToken: string; question: string; limit: AnswerLimit | null; /** 框里现在的内容 */ value: string }

/** 题目去掉必填标记和框旁边的计数（0 / 300） */
export const questionTitle = (text: string) => text.replace(/\s+/g, ' ').replace(/\s*\d+\s*[/／]\s*\d+\s*(字|words?|characters?)?\s*$/i, '').replace(/[（(]\s*(必填|选填|required|optional)\s*[)）]/gi, '').replace(/^[\s*＊✱]+|[\s*＊✱]+$/g, '').trim();
/** 同一道题：不看空格和必填标记 */
export const sameTitle = (a: string, b: string) => questionTitle(a).replace(/\s/g, '') === questionTitle(b).replace(/\s/g, '');

/** 要写理由、写经过的 */
const ASKS = /为什么|为何|原因|理由|说明|描述|介绍|谈谈|讲讲|讲述|举例|分享|如何|怎样|怎么|哪些|什么|\b(why|how|what|which|describe|explain|tell|share|elaborate|if (so|yes)|provide|details?)\b/i;
const YES_NO = /是否|有无|能否|可否|会不会|能不能|有没有|是不是|愿不愿意|[吗么][？?]?$|^(are|is|do|does|did|have|has|had|will|would|can|could|were|was|may|should)\b|yes\s*\/\s*no/i;
const NOT_QUESTION = /^(备注|留言|评论|附言|其他|其它|地址|链接|网址|简历(内容|全文|文本)?|comments?|notes?|remarks?|address|links?|urls?|resume|cv|resume\s*\/\s*cv)$/i;
/** 多行框要的其实是一项资料，不是一道题 */
const FACT = /(成绩|名称|所在地|地点|城市|时间|日期|年月|等级|类型|电话|编号|学号|专业|学校|排名|分数)$/;
/** 没有标题、题目只写在灰字里的：要像一道题，「请输入」「不超过 500 字」不算 */
export const isAskingHint = (text: string) => /[?？]|为什么|请(说明|介绍|描述|谈|讲|分享|举例)|\b(why|describe|explain|tell us)\b/i.test(text);
/** 多行框的这个题目算不算开放题。是非题、认得出的资料、经历里的描述不算 */
export function isOpenQuestion(title: string, inEntry: boolean): boolean {
  const text = questionTitle(title);
  if ((text.match(/[\p{L}\p{N}]/gu) ?? []).length < 2 || NOT_QUESTION.test(text.replace(/[:：]$/, ''))) return false;
  if (YES_NO.test(text) && !ASKS.test(text.replace(/(有|是)没有|什么时候/g, ''))) return false;
  if (FACT.test(text) && !ASKS.test(text)) return false;
  if (inEntry && !/[?？]|为什么|\bwhy\b/i.test(text)) return false;
  if (isPerJobQuestion(text)) return false;
  // 自我评价既能自动填，也是开放题：没写过的要能生成
  return strictTargets(text).targets.every(target => target === 'thought.self_evaluation');
}
