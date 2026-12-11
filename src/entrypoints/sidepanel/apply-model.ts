import type { Job, EngineApi, OpenAnswer } from '../../contracts';
import { withoutFindingPrefix } from '../../contracts';
export function withOpenAnswer(job: Job, result: Awaited<ReturnType<EngineApi['buildOpenAnswer']>>): Job {
  const answers = job.openAnswers ?? [];
  const old = answers.filter(a => a.lang === result.answer.lang && a.question.trim() === result.answer.question.trim());
  const next = withoutFindingPrefix(job, old.map(a => `answer:${a.id}:`));
  return { ...next, openAnswers: [...answers.filter(a => !old.includes(a)), result.answer], findings: [...next.findings, ...result.findings] };
}
export function withoutOpenAnswer(job: Job, answer: OpenAnswer): Job {
  return { ...withoutFindingPrefix(job, [`answer:${answer.id}:`]), openAnswers: (job.openAnswers ?? []).filter(a => a.id !== answer.id) };
}
