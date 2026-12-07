// 诚实检查总入口。第 ① ② 层纯代码（check.ts）；第 ③ 层另外调用一次模型判断意思（meaning.ts，第 2 轮接入）。
// 生成内容一律用 checkGenerated 跑三层；只想跑 ①② 时用 checkSentences。
export { type CheckContext, checkSentence, checkSentences, checkProfileField } from './check';
export {
  type MeaningCheckItem,
  type MeaningModel,
  MEANING_CHECK_SYSTEM,
  MEANING_FINDING_TYPES,
  checkGenerated,
  meaningCheckItems,
  meaningCheckPrompt,
  meaningCheckSchema,
  meaningFindings,
} from './meaning';
export { normalize, containsQuote, findQuoteSpan } from './normalize';
export { extractNumbers } from './numbers';
export { foldCjkRadicals } from './cjk-radicals';
