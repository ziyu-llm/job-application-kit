import type { CompanyPack, EngineApi, OpenAnswer } from '../../contracts';
import { withoutFindingPrefix } from '../../contracts';
export function withOpenAnswer(pack: CompanyPack, result: Awaited<ReturnType<EngineApi['buildOpenAnswer']>>): CompanyPack {
  const answers = pack.openAnswers ?? [];
  const old = answers.filter(a => a.lang === result.answer.lang && a.question.trim() === result.answer.question.trim());
  const next = withoutFindingPrefix(pack, old.map(a => `answer:${a.id}:`));
  return { ...next, openAnswers: [...answers.filter(a => !old.includes(a)), result.answer], findings: [...next.findings, ...result.findings] };
}
export function withoutOpenAnswer(pack: CompanyPack, answer: OpenAnswer): CompanyPack {
  return { ...withoutFindingPrefix(pack, [`answer:${answer.id}:`]), openAnswers: (pack.openAnswers ?? []).filter(a => a.id !== answer.id) };
}
