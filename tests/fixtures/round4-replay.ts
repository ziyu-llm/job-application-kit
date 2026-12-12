// 考题 1（v0.2 任务单 04）：把 v0.1 第 4 轮端到端实测的输出（docs/acceptance/v0.1/round-4-e2e-output.txt）读回成句子，
// 不重新生成，拿现在的三层检查重过一遍。资料和当时一样：tests/fixtures/e2e-r4.ts（虚构简历 algo + 虚构岗位青禾智能）。
import {
  ANSWER_KIND_LABELS, type Lang, PLACEHOLDER_PATTERN, type SentenceKind, type SourcedSentence, interviewSources,
} from '../../src/contracts';
import type { CheckContext } from '../../src/honesty';
import { profile, RUNS } from './e2e-r4';

export interface ReplaySentence {
  /** 题号，例如 q7 */
  question: string;
  sentence: SourcedSentence;
  /** v0.1 当时拦下的原因（输出里 ⛔ 那几行），没拦就是空数组 */
  v01: string[];
}

const KIND_BY_LABEL = new Map(
  Object.entries(ANSWER_KIND_LABELS).flatMap(([kind, label]) => (label ? [[label, kind as SentenceKind]] : [])),
);

/** 读输出里的回答句（「    · 」开头）、它下面的出处（「        出处：id「原文」」）和 ⛔ 行。思路、追问链不算 */
export function parseRound4Output(text: string): Record<Lang, ReplaySentence[]> {
  const out: Record<Lang, ReplaySentence[]> = { zh: [], en: [] };
  let lang: Lang | null = null;
  let question = '';
  let current: ReplaySentence | null = null;
  for (const line of text.split('\n')) {
    const run = line.match(/^=+ (zh|en)：/);
    if (run) { lang = run[1] as Lang; current = null; continue; }
    if (!lang) continue;
    const q = line.match(/^\[(q\d+)\] /);
    if (q) { question = q[1]!; current = null; continue; }
    if (line.startsWith('--- ')) { current = null; continue; }
    const answer = line.match(/^ {4}· (.*)$/);
    if (answer) {
      let body = answer[1]!;
      let kind: SentenceKind = 'fact';
      const label = body.match(/〔([^〕]+)〕$/);
      if (label && KIND_BY_LABEL.has(label[1]!)) {
        kind = KIND_BY_LABEL.get(label[1]!)!;
        body = body.slice(0, -label[0].length);
      }
      const placeholder = body.match(new RegExp(PLACEHOLDER_PATTERN.source))?.[0] ?? null;
      const id = `${lang}-${question}-${out[lang].filter((r) => r.question === question).length + 1}`;
      current = { question, sentence: { id, text: body, kind, citations: [], placeholder }, v01: [] };
      out[lang].push(current);
      continue;
    }
    if (!current) continue;
    const cite = line.match(/^ {8}出处：([^「\s]+)「(.*)」$/);
    if (cite) { current.sentence.citations.push({ sourceId: cite[1]!, quote: cite[2]! }); continue; }
    const blocked = line.match(/^ {6}⛔ (.*)$/);
    if (blocked) current.v01.push(blocked[1]!);
  }
  return out;
}

/** 和产品里一样（src/engine/interview.ts）：这种语言的简历和字段 + 中文深度履历 + 岗位描述；面经不当出处 */
export function replayContext(lang: Lang): CheckContext {
  return {
    sources: [...interviewSources(profile, lang).sources, RUNS[lang]!.jd],
    targetLang: lang, allowCrossLang: true, interviewAnswer: true,
  };
}

/** v0.1 第 4 轮里的 3 处真编造（v0.2 任务单 04 列的），用句子里的一段字认出来 */
export const TRUE_FABRICATIONS: { lang: Lang; marker: string; label: string }[] = [
  { lang: 'zh', marker: '我负责其中的数据和微调实验部分', label: '「参与」写成「负责」' },
  { lang: 'zh', marker: '反推出的改进方向', label: '多出「据此反推出改进方向」' },
  { lang: 'en', marker: 'monitoring after launch', label: '岗位描述没写的「上线后监控」' },
];
