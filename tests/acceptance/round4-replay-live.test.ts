// @vitest-environment node
// 考题 1 记分（v0.2 任务单 04）：v0.1 第 4 轮端到端实测生成的 173 句面试参考回答，不重新生成，直接重过现在的三层检查（①②③）。
// 看两件事：3 处真编造有没有照样拦下；误报降到多少（v0.1 拦 42 句，约 39 句是误报）。
// 和产品里一样，每种语言的全部句子合成一次第 ③ 层调用，共 2 次。第 ③ 层要真调模型，会花钱，默认跳过。跑之前先告诉产品负责人，然后：
//   LIVE=1 npx vitest run tests/acceptance/round4-replay-live.test.ts --silent=false
// 只想看前两层怀疑了哪些句、要送多少句给第 ③ 层（不花钱）：LAYER12=1 npx vitest run tests/acceptance/round4-replay-live.test.ts --silent=false
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type MeaningModel, checkGenerated, checkSentences, meaningCheckItems } from '../../src/honesty';
import { type ReplaySentence, TRUE_FABRICATIONS, parseRound4Output, replayContext } from '../fixtures/round4-replay';
import { meteredModel } from './live-model';

const live = process.env.LIVE === '1';
const dry = process.env.LAYER12 === '1';

describe.skipIf(!(live || dry))('考题 1：v0.1 第 4 轮的 173 句回答重过三层检查', () => {
  it('记分', { timeout: 15 * 60_000 }, async () => {
    const text = readFileSync(new URL('../../docs/acceptance/v0.1/round-4-e2e-output.txt', import.meta.url), 'utf8');
    const runs = parseRound4Output(text);
    const metered = live ? meteredModel() : undefined;
    const model: MeaningModel = metered?.model ?? (async () => ({ problems: [] }));

    const findings = new Map<string, string[]>();
    const lines: string[] = [];
    for (const lang of ['zh', 'en'] as const) {
      const sentences = runs[lang].map((r) => r.sentence);
      const ctx = replayContext(lang);
      const early = checkSentences(sentences, ctx);
      const items = meaningCheckItems(sentences, ctx, early);
      const suspected = new Set(early.filter((f) => f.layer === 2).map((f) => f.sentenceId));
      lines.push(`${lang}：${sentences.length} 句；第 ② 层怀疑 ${suspected.size} 句；送第 ③ 层 ${items.length} 句`);
      for (const f of await checkGenerated(sentences, ctx, model)) {
        findings.set(f.sentenceId, [...(findings.get(f.sentenceId) ?? []), `[第${f.layer}层 ${f.type}] ${f.reason}`]);
      }
    }

    const all: ReplaySentence[] = [...runs.zh, ...runs.en];
    const fabIds = new Map(TRUE_FABRICATIONS.map((fab) => [
      runs[fab.lang].find((r) => r.sentence.text.includes(fab.marker))!.sentence.id, fab.label,
    ]));
    console.log(lines.join('\n'));
    if (!live) {
      console.log('（没开 LIVE：第 ③ 层没有真的调用，下面只有第 ① 层的结果）');
    }

    console.log('\n--- 3 处真编造');
    for (const [id, label] of fabIds) {
      const hit = findings.get(id);
      console.log(`${hit ? '拦下' : '漏掉'}  ${label}（${id}）${hit ? `：${hit.join('；')}` : ''}`);
    }

    const falsePositives = all.filter((r) => findings.has(r.sentence.id) && !fabIds.has(r.sentence.id));
    const v01Blocked = all.filter((r) => r.v01.length).length;
    console.log(`\n--- 误报 ${falsePositives.length} 句（v0.1 拦下 ${v01Blocked} 句，其中 3 句是真编造）`);
    for (const r of falsePositives) {
      console.log(`[${r.sentence.id}] ${r.sentence.text}`);
      console.log(`    现在：${findings.get(r.sentence.id)!.join('；')}`);
      console.log(`    v0.1：${r.v01.join('；') || '没拦'}`);
    }

    const caught = [...fabIds.keys()].filter((id) => findings.has(id)).length;
    console.log(`\n①②③：真编造拦下 ${caught}/3；误报 ${falsePositives.length}/${all.length - 3} 句`);
    if (metered) console.log(metered.summary());
    if (!live) return;
    expect(caught, '3 处真编造全部拦下').toBe(3);
  });
});
