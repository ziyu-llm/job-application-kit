// 诚实检查总入口。第 ① ② 层纯代码（check.ts）；第 ③ 层另外调用一次模型判断意思（meaning.ts）。v0.2 起 ① 查出的直接拦，② 只怀疑、由 ③ 定。
// 生成内容一律用 checkGenerated 跑三层（② 只怀疑，由 ③ 定，见 ADR 0002）；只想看 ①② 查出了什么时用 checkSentences。
export { type CheckContext, checkSentence, checkSentences, checkProfileField } from './check';
export {
  type MeaningCheckItem,
  type Suspicion,
  type MeaningModel,
  MEANING_CHECK_SYSTEM,
  MEANING_FINDING_TYPES,
  checkGenerated,
  isBlocking,
  meaningCheckItems,
  meaningCheckPrompt,
  meaningCheckSchema,
  meaningFindings,
} from './meaning';
export { normalize, containsQuote, findQuoteSpan } from './normalize';
export { extractNumbers } from './numbers';
export { foldCjkRadicals } from './cjk-radicals';
