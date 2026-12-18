import {
  type EngineApi, type JsonSchema, type Lang, type Profile, type SourcedSentence, type TailoringChange, type OpenAnswer,
  HONESTY_RULES, TAILORING_RULES, OPEN_ANSWER_RULES, OPEN_ANSWER_COMPRESS_RULES, MissingResumeError,
  generatedSentenceSchema, openAnswerSentenceSchema, tailoringOutputSchema, openAnswerOutputSchema,
  hasResume, profileToSources, resumeText, sourceId, validateSchema, countByUnit, limitOverBy, openAnswerText,
} from '../contracts';
import { findQuoteSpan } from '../honesty';
import { structuredOutput, type ModelCall } from './model';

/** 去掉首尾空白和空的 */
export const trimmed = (lines: string[]) => lines.map((line) => line.trim()).filter(Boolean);

function material(profile: Profile, lang: Lang) {
  if (!hasResume(profile, lang)) throw new MissingResumeError(lang);
  const sources = profileToSources(profile).filter((source) => source.lang === lang
    && ['resume', 'profile_field', 'profile_thought'].includes(source.kind));
  return { resume: resumeText(profile, lang), sources };
}

/** 「可自行补充」只是建议：模型漏写或写坏了当没有，不能因此丢掉正文 */
export const suggestionLines = (value: unknown): string[] =>
  trimmed(Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string') : []);
const withSuggestions = (value: unknown): unknown => value && typeof value === 'object' && !Array.isArray(value)
  ? { ...value, suggestions: suggestionLines((value as { suggestions?: unknown }).suggestions) } : value;

/** Check the envelope while letting each bad entry be discarded independently. */
function entries(output: unknown, schema: JsonSchema, key: string, error: string): unknown[] {
  const envelope: JsonSchema = {
    ...schema, properties: { ...schema.properties, [key]: { type: 'array' } },
  };
  if (validateSchema(envelope, output).length) throw new Error(error);
  return (output as Record<string, unknown[]>)[key]!;
}

function sentence(value: unknown, id: string, schema: JsonSchema = generatedSentenceSchema): SourcedSentence | null {
  if (validateSchema(schema, value).length) return null;
  const result = { ...(value as Omit<SourcedSentence, 'id' | 'placeholder'>), placeholder: null, id };
  return result.text.trim() ? result : null;
}

function answerSentences(output: unknown, answerId: string, error: string): SourcedSentence[] {
  const sentences: SourcedSentence[] = [];
  for (const candidate of entries(output, openAnswerOutputSchema, 'sentences', error)) {
    const parsed = sentence(candidate, `answer:${answerId}:${sentences.length + 1}`, openAnswerSentenceSchema);
    if (parsed) sentences.push(parsed);
  }
  return sentences;
}

export function createApplyEngine(model: ModelCall): Pick<EngineApi, 'buildTailoring' | 'buildOpenAnswer'> {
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
      for (const candidate of entries(output, tailoringOutputSchema, 'changes', error).map(withSuggestions)) {
        if (validateSchema(tailoringOutputSchema.properties.changes.items, candidate).length) {
          dropped++;
          continue;
        }
        const raw = candidate as { before: string; after: unknown; reason: string; suggestions: string[] };
        const span = findQuoteSpan(resume, raw.before);
        const id = `c${changes.length + 1}`;
        const after = raw.after === null ? null : sentence(raw.after, `tailor:${id}`);
        if (!span || (raw.after !== null && !after)) {
          dropped++;
          continue;
        }
        changes.push({ id, before: resume.slice(span.start, span.end), after, reason: raw.reason, suggestions: raw.suggestions });
      }
      // 模型给了改动、却一条都用不了：报错，不拿一份空清单换掉用户原来的
      if (dropped > 0 && !changes.length) throw new Error('这次生成的改动都和简历对不上，没有保存，请重试');
      return {
        tailoring: { lang, resumeImportedAt: profile.resumes[lang]?.importedAt ?? '', basis: 'entries', changes, createdAt: new Date().toISOString() },
        dropped,
      };
    },
    async buildOpenAnswer({ jd, profile, lang, question, limit, notes: given, previous }) {
      const { sources } = material(profile, lang);
      const error = 'Claude 返回的开放题回答格式不正确，请重试';
      const notes = trimmed([...(given ?? [])]);
      const told = notes.map((text, i) => ({ id: `note:${i + 1}`, text }));
      const rules = `${OPEN_ANSWER_RULES}\n回答用${lang === 'zh' ? '中文' : '英文'}写。`;
      const output = await structuredOutput(model, {
        system: rules,
        prompt: JSON.stringify({
          lang, jd, sources, question, ...(limit !== null ? { limit } : {}),
          ...(told.length ? { notes: told } : {}), ...(previous?.trim() ? { previous: previous.trim() } : {}),
        }),
        schema: openAnswerOutputSchema,
      }, error);
      const id = crypto.randomUUID();
      const answer: OpenAnswer = {
        id, question, lang, limit, sentences: answerSentences(output, id, error), createdAt: new Date().toISOString(),
      };
      const ask = (output as { ask: string | null }).ask?.trim();
      if (ask) answer.ask = ask;
      if (notes.length) answer.notes = notes;
      const previousText = openAnswerText(answer);
      if (limit && limitOverBy(previousText, limit) > 0) {
        const compressed = await structuredOutput(model, {
          system: `${OPEN_ANSWER_RULES}\n\n${OPEN_ANSWER_COMPRESS_RULES}\n回答用${lang === 'zh' ? '中文' : '英文'}写。`,
          prompt: JSON.stringify({
            lang, jd, sources, question, limit, ...(told.length ? { notes: told } : {}),
            previous: answer.sentences.map(({ text, kind, citations }) => ({ text, kind, citations })),
          }),
          schema: openAnswerOutputSchema,
        }, error);
        answer.compressedFrom = countByUnit(previousText, limit.unit);
        answer.sentences = answerSentences(compressed, id, error);
      }
      return { answer };
    },
  };
}
