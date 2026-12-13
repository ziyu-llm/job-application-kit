// 在原文里找引用：比较前统一写法，判断在不在、在哪一段。纯代码，不调模型。
// 以前的三层诚实检查 2026-12-12 起不用，代码已删（ADR 0007）。
export { normalize, containsQuote, findQuoteSpan } from './normalize';
export { foundCitations } from './citations';
export { fieldFoundInResume } from './profile-field';
export { foldCjkRadicals } from './cjk-radicals';
