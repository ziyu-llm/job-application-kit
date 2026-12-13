import {
  answerExperienceSchema, answerVersionSchema, INTERVIEW_ANSWER_BATCH, INTERVIEW_ANSWER_RULES, INTERVIEW_HONESTY_RULES,
  INTERVIEW_MAX_QUESTIONS, INTERVIEW_MAX_VERSIONS, INTERVIEW_QUESTION_RULES, MULTI_VERSION_TYPES,
  interviewAnswersOutputSchema, interviewProjects, interviewQuestionsOutputSchema,
  interviewSentenceSchema, interviewSources, prepVersionSentenceId, validateSchema,
  type AnswerVersion, type Citation, type DrillDown, type EngineApi, type InterviewQuestion, type JsonSchema,
  type QuestionBasis, type Source, type SourcedSentence,
} from '../contracts';
import { findQuoteSpan, normalize } from '../honesty';
import { suggestionLines, trimmed } from './apply';
import { structuredOutput, type ModelCall } from './model';

const FORMAT_ERROR = 'Claude 返回的模拟面试题库格式不正确，请重试';
const ANSWER_ITEM_SCHEMA = interviewAnswersOutputSchema.properties.answers.items;

type PromptQuestion = Omit<InterviewQuestion, 'answer'>;
type RawQuestion = Pick<PromptQuestion, 'question' | 'outline'> & {
  type: NonNullable<InterviewQuestion['type']>;
  basis: { kind: QuestionBasis['kind']; sourceId: string | null; quote: string };
};
type RawDrillDown = { projectId: string; sourceId: string; quote: string; chain: string[] };
type Material = Pick<Parameters<EngineApi['buildInterviewPack']>[0], 'lang' | 'jd'> & { sources: Source[] };

function envelope(schema: JsonSchema): JsonSchema {
  return {
    ...schema,
    properties: Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, property]) => [
      key, property.type === 'array' ? { type: 'array' } : property,
    ])),
  };
}

function exactQuote(source: Source | undefined, quote: string): string | undefined {
  if (!source) return;
  const span = findQuoteSpan(source.text, quote);
  if (span) return source.text.slice(span.start, span.end);
}

function questionBasis(
  raw: RawQuestion['basis'], jd: Source, notes: ReadonlyMap<string, Source>, gaps: ReadonlySet<string>,
): QuestionBasis | undefined {
  if (raw.kind === 'gap') {
    const quote = raw.quote.trim();
    if (raw.sourceId === null && quote && gaps.has(quote)) return { kind: 'gap', sourceId: null, quote };
    return;
  }
  if (raw.sourceId === null) return;
  const source = raw.kind === 'jd' ? (raw.sourceId === jd.id ? jd : undefined) : notes.get(raw.sourceId);
  const quote = exactQuote(source, raw.quote);
  if (quote) return { kind: raw.kind, sourceId: raw.sourceId, quote };
}

function parseQuestions(
  candidates: unknown[], jd: Source, notes: Source[], gaps: string[],
): { questions: PromptQuestion[]; dropped: number } {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const gapSet = new Set(gaps);
  const questions: PromptQuestion[] = [];
  let dropped = 0;
  for (const candidate of candidates) {
    if (validateSchema(interviewQuestionsOutputSchema.properties.questions.items, candidate).length) {
      dropped++;
      continue;
    }
    const raw = candidate as RawQuestion;
    const question = raw.question.trim();
    const basis = questionBasis(raw.basis, jd, byId, gapSet);
    if (!question || !basis) {
      dropped++;
      continue;
    }
    if (questions.length < INTERVIEW_MAX_QUESTIONS) {
      questions.push({
        id: `q${questions.length + 1}`, question, type: raw.type, basis,
        outline: trimmed(raw.outline),
      });
    }
  }
  return { questions, dropped };
}

function parseDrillDowns(
  candidates: unknown[], projects: ReturnType<typeof interviewProjects>, sources: Source[],
): DrillDown[] {
  const titles = new Map(projects.map((project) => [project.id, project.title]));
  const byId = new Map(sources.map((source) => [source.id, source]));
  const used = new Set<string>();
  const drillDowns: DrillDown[] = [];
  for (const candidate of candidates) {
    if (validateSchema(interviewQuestionsOutputSchema.properties.drillDowns.items, candidate).length) continue;
    const { projectId, sourceId, quote, chain } = candidate as RawDrillDown;
    const projectTitle = titles.get(projectId);
    if (!projectTitle || used.has(projectId) || chain.length !== 3) continue;
    const [first, second, third] = chain.map((step) => step.trim());
    const original = exactQuote(byId.get(sourceId), quote);
    if (!first || !second || !third || !original) continue;
    used.add(projectId);
    drillDowns.push({ projectId, projectTitle, basis: { sourceId, quote: original }, chain: [first, second, third] });
  }
  return drillDowns;
}

/** 一组句子里格式对、不是空的留下，按留下的顺序编 id */
function parseSentences(values: unknown[], id: (index: number) => string): SourcedSentence[] {
  const out: SourcedSentence[] = [];
  for (const value of values) {
    if (validateSchema(interviewSentenceSchema, value).length) continue;
    const sentence = value as Omit<SourcedSentence, 'id' | 'placeholder'>;
    if (!sentence.text.trim()) continue;
    out.push({ ...sentence, placeholder: null, id: id(out.length + 1) });
  }
  return out;
}

const DEEP = 'deep|';
/** 这版经历指的是哪件事。深度履历一条就是一件事，引它的哪一句都算同一件；简历整份共用一个 id，只能看引的是哪一句 */
function experienceKeys({ text, citations }: SourcedSentence, deepIds: ReadonlySet<string>): string[] {
  if (!citations.length) return [normalize(text)];
  return [...new Set(citations.map(({ sourceId, quote }) => deepIds.has(sourceId) ? DEEP + sourceId : `${sourceId}|${normalize(quote)}`))].sort();
}
/** 引用完全一样，或者都引了深度履历里的同一条 */
const sameExperience = (a: string[], b: string[]) => a.join('\n') === b.join('\n') || a.some((key) => key.startsWith(DEEP) && b.includes(key));

/**
 * 一道题的几版回答（任务单 14）。只留：格式对的版本；技术基础、你的短板（和没有类型的旧题）只留第 1 版；
 * 第 2 版起必须写了用的经历，而且和前面几版用的不是同一段（sameExperience）；最多 INTERVIEW_MAX_VERSIONS 版。
 * 既没有回答也没有思路的版本丢掉。用的经历一律当关于用户的话（kind = fact，不留空）。
 */
function parseVersions(questionId: string, type: InterviewQuestion['type'], values: unknown[], deepIds: ReadonlySet<string>): AnswerVersion[] {
  const max = type && MULTI_VERSION_TYPES.includes(type) ? INTERVIEW_MAX_VERSIONS : 1;
  // suggestions 漏写了不影响这一版（suggestionLines 当没有）
  const itemEnvelope: JsonSchema = { ...envelope(answerVersionSchema), required: answerVersionSchema.required.filter((key) => key !== 'suggestions') };
  const versions: AnswerVersion[] = [];
  const usedExperiences: string[][] = [];
  for (const value of values) {
    if (versions.length >= max) break;
    if (validateSchema(itemEnvelope, value).length) continue;
    const raw = value as { experience: unknown; outline: unknown[]; sentences: unknown[]; suggestions?: unknown };
    const n = versions.length + 1;
    let experience: SourcedSentence | null = null;
    if (raw.experience !== null && !validateSchema(answerExperienceSchema, raw.experience).length) {
      const { text, citations } = raw.experience as { text: string; citations: Citation[] };
      if (text.trim()) {
        experience = { id: prepVersionSentenceId(questionId, n, 'e'), text: text.trim(), kind: 'fact', citations, placeholder: null };
      }
    }
    if (n > 1 && !experience) continue;
    const used = experience && experienceKeys(experience, deepIds);
    if (used && usedExperiences.some((before) => sameExperience(before, used))) continue;
    const outline = parseSentences(raw.outline, (i) => prepVersionSentenceId(questionId, n, `o${i}`));
    const answer = parseSentences(raw.sentences, (i) => prepVersionSentenceId(questionId, n, `a${i}`));
    if (!outline.length && !answer.length) continue;
    versions.push({ experience, outline, answer, suggestions: suggestionLines(raw.suggestions) });
    // 留下来的版本才算用过这段经历：空的版本丢掉以后，不能再挡住后面写完整的那版
    if (used) usedExperiences.push(used);
  }
  return versions;
}

async function answerBatch(
  model: ModelCall, material: Material, questions: PromptQuestion[],
): Promise<InterviewQuestion[]> {
  const output = await structuredOutput(model, {
    system: `${INTERVIEW_HONESTY_RULES}\n\n${INTERVIEW_ANSWER_RULES}`,
    // 写回答带 { id, question, type, basis, outline }（engine.ts 的约定）：type 决定这道题能不能给多版（任务单 14）
    prompt: JSON.stringify({ ...material, questions: questions.map(({ id, question, type, basis, outline }) => ({ id, question, type, basis, outline })) }),
    schema: interviewAnswersOutputSchema,
  }, FORMAT_ERROR);
  if (validateSchema(envelope(interviewAnswersOutputSchema), output).length) throw new Error(FORMAT_ERROR);
  const byId = new Map(questions.map((question) => [question.id, question]));
  const answers = new Map<string, AnswerVersion[]>();
  const deepIds = new Set(material.sources.filter(({ kind }) => kind === 'deep_notes').map(({ id }) => id));
  const itemEnvelope = envelope(ANSWER_ITEM_SCHEMA);
  for (const candidate of (output as { answers: unknown[] }).answers) {
    if (validateSchema(itemEnvelope, candidate).length) continue;
    const { questionId, versions } = candidate as { questionId: string; versions: unknown[] };
    const question = byId.get(questionId);
    if (!question || answers.has(questionId)) continue;
    answers.set(questionId, parseVersions(questionId, question.type, versions, deepIds));
  }
  return questions.map((question) => {
    const versions = answers.get(question.id) ?? [];
    return versions.length ? { ...question, answer: [], versions } : { ...question, answer: [] };
  });
}

export function createInterviewEngine(model: ModelCall): Pick<EngineApi, 'buildInterviewPack'> {
  return {
    async buildInterviewPack({ jd, notes, gaps, profile, lang }) {
      const { resumeLang, sources } = interviewSources(profile, lang);
      const projects = interviewProjects(profile, resumeLang);
      const output = await structuredOutput(model, {
        system: INTERVIEW_QUESTION_RULES,
        prompt: JSON.stringify({ lang, jd, notes, gaps, projects, sources }),
        schema: interviewQuestionsOutputSchema,
      }, FORMAT_ERROR);
      if (validateSchema(envelope(interviewQuestionsOutputSchema), output).length) throw new Error(FORMAT_ERROR);
      const raw = output as { questions: unknown[]; drillDowns: unknown[] };
      const { questions: drafted, dropped } = parseQuestions(raw.questions, jd, notes, gaps);
      const drillDowns = parseDrillDowns(raw.drillDowns, projects, sources);
      const batches: Promise<InterviewQuestion[]>[] = [];
      const material = { lang, jd, sources };
      for (let start = 0; start < drafted.length; start += INTERVIEW_ANSWER_BATCH) {
        batches.push(answerBatch(model, material, drafted.slice(start, start + INTERVIEW_ANSWER_BATCH)));
      }
      const questions = (await Promise.all(batches)).flat();
      // 一道题的回答都没有：报错，不拿没有回答的题库换掉用户原来的
      if (questions.length && !questions.some((question) => question.versions?.length)) throw new Error(FORMAT_ERROR);
      return {
        interviewPack: { lang, questions, drillDowns, noteIds: notes.map(({ id }) => id), createdAt: new Date().toISOString() },
        dropped,
      };
    },
  };
}
