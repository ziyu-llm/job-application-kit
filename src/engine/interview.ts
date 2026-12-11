import {
  INTERVIEW_ANSWER_BATCH, INTERVIEW_ANSWER_RULES, INTERVIEW_HONESTY_RULES,
  INTERVIEW_MAX_QUESTIONS, INTERVIEW_QUESTION_RULES,
  interviewAnswersOutputSchema, interviewProjects, interviewQuestionsOutputSchema,
  interviewSentenceSchema, interviewSources, prepSentenceId, validateSchema,
  type DrillDown, type EngineApi, type InterviewQuestion, type JsonSchema,
  type QuestionBasis, type Source, type SourcedSentence,
} from '../contracts';
import { checkGenerated, findQuoteSpan, type MeaningModel } from '../honesty';
import { structuredOutput, type ModelCall } from './model';

const FORMAT_ERROR = 'Claude 返回的面试准备包格式不正确，请重试';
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
        outline: raw.outline.map((line) => line.trim()).filter(Boolean),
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

async function answerBatch(
  model: ModelCall, material: Material, questions: PromptQuestion[],
): Promise<InterviewQuestion[]> {
  const output = await structuredOutput(model, {
    system: `${INTERVIEW_HONESTY_RULES}\n\n${INTERVIEW_ANSWER_RULES}`,
    // 写回答只带 { id, question, basis, outline }（engine.ts 的约定），题目类型只给界面分组用
    prompt: JSON.stringify({ ...material, questions: questions.map(({ id, question, basis, outline }) => ({ id, question, basis, outline })) }),
    schema: interviewAnswersOutputSchema,
  }, FORMAT_ERROR);
  if (validateSchema(envelope(interviewAnswersOutputSchema), output).length) throw new Error(FORMAT_ERROR);
  const expected = new Set(questions.map(({ id }) => id));
  const answers = new Map<string, SourcedSentence[]>();
  const itemEnvelope = envelope(ANSWER_ITEM_SCHEMA);
  for (const candidate of (output as { answers: unknown[] }).answers) {
    if (validateSchema(itemEnvelope, candidate).length) continue;
    const { questionId, sentences } = candidate as { questionId: string; sentences: unknown[] };
    if (!expected.has(questionId) || answers.has(questionId)) continue;
    const answer: SourcedSentence[] = [];
    for (const value of sentences) {
      if (validateSchema(interviewSentenceSchema, value).length) continue;
      const sentence = value as Omit<SourcedSentence, 'id'>;
      if (!sentence.text.trim()) continue;
      answer.push({ ...sentence, id: prepSentenceId(questionId, answer.length + 1) });
    }
    answers.set(questionId, answer);
  }
  return questions.map((question) => ({ ...question, answer: answers.get(question.id) ?? [] }));
}

export function createInterviewEngine(model: ModelCall): Pick<EngineApi, 'buildInterviewPack'> {
  const meaningModel: MeaningModel = async (request) => {
    const output = await structuredOutput(model, request, FORMAT_ERROR);
    if (validateSchema(request.schema, output).length) throw new Error(FORMAT_ERROR);
    return output;
  };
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
      const findings = questions.length
        ? await checkGenerated(questions.flatMap(({ answer }) => answer),
          { sources: [...sources, jd], targetLang: lang, allowCrossLang: true, interviewAnswer: true }, meaningModel)
        : [];
      return {
        interviewPack: { lang, questions, drillDowns, noteIds: notes.map(({ id }) => id), createdAt: new Date().toISOString() },
        findings, dropped,
      };
    },
  };
}
