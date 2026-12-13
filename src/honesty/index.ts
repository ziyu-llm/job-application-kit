// 2026-12-12 起三个功能写完不再检查（ADR 0007）。产品里还在用的只有 containsQuote / findQuoteSpan / normalize / foldCjkRadicals / checkProfileField；其余是停用的三层诚实检查。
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
