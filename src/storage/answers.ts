// 岗位里存着的开放题回答：找、换、删
import { sameTitle, type Job, type EngineApi, type Lang, type OpenAnswer } from '../contracts';
const sameQuestion = (a: OpenAnswer, question: string, lang: Lang) => a.lang === lang && sameTitle(a.question, question);
/** 这道题已有的回答 */
export const answerTo = (job: Job | undefined, question: string, lang: Lang) => job?.openAnswers?.find(a => sameQuestion(a, question, lang));
/** 这道题已有的回答里有用户自己写的内容（手改过、补过一句）：重新生成会把它换掉，要先拦住 */
export function hasOwnWriting(job: Job, question: string, lang: Lang): boolean {
  return (job.openAnswers ?? []).some(a => sameQuestion(a, question, lang) && (a.userText !== undefined || !!a.userAddition?.trim()));
}
/** 同一种语言、同一道题只留最新的回答 */
export function withOpenAnswer(job: Job, result: Awaited<ReturnType<EngineApi['buildOpenAnswer']>>): Job {
  const others = (job.openAnswers ?? []).filter(a => !sameQuestion(a, result.answer.question, result.answer.lang));
  return { ...job, openAnswers: [...others, result.answer] };
}
export function withoutOpenAnswer(job: Job, answer: OpenAnswer): Job {
  return { ...job, openAnswers: (job.openAnswers ?? []).filter(a => a.id !== answer.id) };
}
