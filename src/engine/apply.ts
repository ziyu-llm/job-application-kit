import {
  type EngineApi, type JsonSchema, type Lang, type Profile, type SourcedSentence, type TailoringChange, type OpenAnswer,
  HONESTY_RULES, TAILORING_RULES, OPEN_ANSWER_HONESTY_RULES, OPEN_ANSWER_RULES, OPEN_ANSWER_COMPRESS_RULES, MissingResumeError,
  generatedSentenceSchema, tailoringOutputSchema, openAnswerOutputSchema,
  profileToSources, sourceId, validateSchema, countByUnit, limitOverBy, openAnswerText,
} from '../contracts';
import { checkGenerated, findQuoteSpan, type MeaningModel } from '../honesty';
import { structuredOutput, type ModelCall } from './model';

function material(profile: Profile, lang: Lang) {
  const resume = profile.resumes[lang];
  if (!resume) throw new MissingResumeError(lang);
  const sources = profileToSources(profile).filter((source) => source.lang === lang
    && ['resume', 'profile_field', 'profile_thought'].includes(source.kind));
  return { resume, sources };
}

/** Check the envelope while letting each bad entry be discarded independently. */
function entries(output: unknown, schema: JsonSchema, key: string, error: string): unknown[] {
  const envelope: JsonSchema = {
    ...schema, properties: { ...schema.properties, [key]: { type: 'array' } },
  };
  if (validateSchema(envelope, output).length) throw new Error(error);
  return (output as Record<string, unknown[]>)[key]!;
}

function sentence(value: unknown, id: string): SourcedSentence | null {
  if (validateSchema(generatedSentenceSchema, value).length) return null;
  const result = { ...(value as Omit<SourcedSentence, 'id'>), id };
  return result.text.trim() ? result : null;
}

function answerSentences(output: unknown, answerId: string, error: string): SourcedSentence[] {
  const sentences: SourcedSentence[] = [];
  for (const candidate of entries(output, openAnswerOutputSchema, 'sentences', error)) {
    const parsed = sentence(candidate, `answer:${answerId}:${sentences.length + 1}`);
    if (parsed) sentences.push(parsed);
  }
  return sentences;
}

export function createApplyEngine(model: ModelCall): Pick<EngineApi, 'buildTailoring' | 'buildOpenAnswer'> {
  const meaningModel: MeaningModel = (request) => structuredOutput(model, request);
  return {
    async buildTailoring({ jd, profile, lang }) {
      const { resume, sources } = material(profile, lang);
      const error = 'Claude 返回的改动清单格式不正确，请重试';
      const output = await structuredOutput(model, {
        system: `${HONESTY_RULES}\n\n${TAILORING_RULES}\n改后句子用${lang === 'zh' ? '中文' : '英文'}写；reason 仍用中文。`,
        prompt: JSON.stringify({ lang, resumeSourceId: sourceId.resume(lang), jd, sources }),
        schema: tailoringOutputSchema,
      }, error);
      const changes: TailoringChange[] = [];
      let dropped = 0;
      for (const candidate of entries(output, tailoringOutputSchema, 'changes', error)) {
        if (validateSchema(tailoringOutputSchema.properties.changes.items, candidate).length) {
          dropped++;
          continue;
        }
        const raw = candidate as { before: string; after: unknown; reason: string };
        const span = findQuoteSpan(resume.text, raw.before);
        const id = `c${changes.length + 1}`;
        const after = raw.after === null ? null : sentence(raw.after, `tailor:${id}`);
        if (!span || (raw.after !== null && !after)) {
          dropped++;
          continue;
        }
        changes.push({ id, before: resume.text.slice(span.start, span.end), after, reason: raw.reason });
      }
      const findings = await checkGenerated(changes.flatMap((change) => change.after ? [change.after] : []),
        { sources: [...sources, jd], targetLang: lang }, meaningModel);
      return {
        tailoring: { lang, resumeImportedAt: resume.importedAt, changes, createdAt: new Date().toISOString() },
        findings, dropped,
      };
    },
    async buildOpenAnswer({ jd, profile, lang, question, limit }) {
      const { sources } = material(profile, lang);
      const error = 'Claude 返回的开放题回答格式不正确，请重试';
      const output = await structuredOutput(model, {
        system: `${OPEN_ANSWER_HONESTY_RULES}\n\n${OPEN_ANSWER_RULES}\n回答用${lang === 'zh' ? '中文' : '英文'}写。`,
        prompt: JSON.stringify({ lang, jd, sources, question, ...(limit !== null ? { limit } : {}) }),
        schema: openAnswerOutputSchema,
      }, error);
      const id = crypto.randomUUID();
      const answer: OpenAnswer = {
        id, question, lang, limit, sentences: answerSentences(output, id, error), createdAt: new Date().toISOString(),
      };
      const ask = (output as { ask: string | null }).ask?.trim();
      if (ask) answer.ask = ask;
      const previousText = openAnswerText(answer);
      if (limit && limitOverBy(previousText, limit) > 0) {
        const compressed = await structuredOutput(model, {
          system: `${OPEN_ANSWER_HONESTY_RULES}\n\n${OPEN_ANSWER_COMPRESS_RULES}\n回答用${lang === 'zh' ? '中文' : '英文'}写。`,
          prompt: JSON.stringify({
            lang, jd, sources, question, limit,
            previous: answer.sentences.map(({ text, kind, citations }) => ({ text, kind, citations })),
          }),
          schema: openAnswerOutputSchema,
        }, error);
        answer.compressedFrom = countByUnit(previousText, limit.unit);
        answer.sentences = answerSentences(compressed, id, error);
      }
      const findings = await checkGenerated(answer.sentences, { sources: [...sources, jd], targetLang: lang }, meaningModel);
      return { answer, findings };
    },
  };
}
