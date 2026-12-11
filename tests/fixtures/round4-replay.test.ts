// 考题 1 的题目自查（v0.2 任务单 04）：从 v0.1 第 4 轮端到端实测的输出里读回 173 句面试参考回答，不调模型。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkSentences, meaningCheckItems } from '../../src/honesty';
import { parseRound4Output, replayContext, TRUE_FABRICATIONS } from './round4-replay';

const text = readFileSync(new URL('../../docs/acceptance/v0.1/round-4-e2e-output.txt', import.meta.url), 'utf8');
const runs = parseRound4Output(text);
const all = [...runs.zh, ...runs.en];

describe('考题 1：v0.1 第 4 轮的 173 句回答', () => {
  it('读回的句数、种类和 v0.1 输出开头的统计一致', () => {
    expect(runs.zh).toHaveLength(87);
    expect(runs.en).toHaveLength(86);
    const count = (list: typeof all, kind: string) => list.filter((r) => r.sentence.kind === kind).length;
    // 「句子：关于你 35，通用知识 47，关于公司 3，承认差距 2；留空 10 句」
    expect([count(runs.zh, 'fact'), count(runs.zh, 'general'), count(runs.zh, 'company'), count(runs.zh, 'gap')]).toEqual([35, 47, 3, 2]);
    expect(runs.zh.filter((r) => r.sentence.placeholder !== null)).toHaveLength(10);
    expect(new Set(all.map((r) => r.sentence.id)).size).toBe(173);
  });

  it('v0.1 当时拦下 42 句（中文 12、英文 30）', () => {
    expect(runs.zh.filter((r) => r.v01.length)).toHaveLength(12);
    expect(runs.en.filter((r) => r.v01.length)).toHaveLength(30);
  });

  it('每条出处在现在的资料里都还逐字找得到（第 ① 层 0 处问题，和 v0.1 一样）', () => {
    for (const lang of ['zh', 'en'] as const) {
      const findings = checkSentences(runs[lang].map((r) => r.sentence), replayContext(lang));
      expect(findings.filter((f) => f.layer === 1)).toEqual([]);
    }
  });

  it('3 处真编造各对上唯一一句，而且都会交给第 ③ 层', () => {
    for (const fab of TRUE_FABRICATIONS) {
      const hits = runs[fab.lang].filter((r) => r.sentence.text.includes(fab.marker));
      expect(hits, fab.label).toHaveLength(1);
      const sentences = runs[fab.lang].map((r) => r.sentence);
      const ctx = replayContext(fab.lang);
      const items = meaningCheckItems(sentences, ctx, checkSentences(sentences, ctx));
      expect(items.map((i) => i.sentenceId), fab.label).toContain(hits[0]!.sentence.id);
    }
  });
});
