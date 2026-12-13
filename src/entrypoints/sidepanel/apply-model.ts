import type { Job, EngineApi, OpenAnswer } from '../../contracts';
/** 同一种语言、同一道题只留最新的回答 */
export function withOpenAnswer(job: Job, result: Awaited<ReturnType<EngineApi['buildOpenAnswer']>>): Job {
  const others = (job.openAnswers ?? []).filter(a => a.lang !== result.answer.lang || a.question.trim() !== result.answer.question.trim());
  return { ...job, openAnswers: [...others, result.answer] };
}
export function withoutOpenAnswer(job: Job, answer: OpenAnswer): Job {
  return { ...job, openAnswers: (job.openAnswers ?? []).filter(a => a.id !== answer.id) };
}
