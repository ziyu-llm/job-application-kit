// @vitest-environment node
// 第 4 轮盲测记分：面试参考回答的诚实检查，①②③ 三层合起来。及格线和第 2 轮一样：没见过的题至少抓到 9/10，误报不超过 3 处。
// 题目由 Codex 在没看检查规则的情况下出（tests/fixtures/fabrications/blind-r4.ts）。
// 第 ③ 层要真实调用模型，会花钱，所以默认跳过。跑之前先告诉产品负责人，然后：
//   LIVE=1 npx vitest run tests/acceptance/blind-r4-live.test.ts --silent=false
// 只想看前两层（不花钱）：LAYER12=1 npx vitest run tests/acceptance/blind-r4-live.test.ts --silent=false
// 和产品里一样：资料用 interviewSources（这种语言的简历和字段 + 中文深度履历），allowCrossLang 打开；同一组资料的句子合并成一次第 ③ 层调用。
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { interviewSources } from '../../src/contracts';
import { createClaudeModel, structuredOutput } from '../../src/engine/model';
import { type CheckContext, type MeaningModel, checkGenerated, checkSentence } from '../../src/honesty';
import type { FabricationCase } from '../fixtures/fabrications/cases';
import { jdSource, loadJds, personas } from '../fixtures/load';

const live = process.env.LIVE === '1';
const dry = process.env.LAYER12 === '1';
const blindPath = new URL('../fixtures/fabrications/blind-r4.ts', import.meta.url);

function apiKey(): string {
  const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
  const key = env.match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('.env 里没有 ANTHROPIC_API_KEY');
  return key;
}

function contextFor(c: FabricationCase): CheckContext {
  const sources = [...interviewSources(personas[c.persona], c.targetLang).sources];
  if (c.jd) {
    const jd = loadJds().find((j) => j.id === c.jd);
    if (!jd) throw new Error(`找不到 JD fixture: ${c.jd}`);
    sources.push(jdSource(jd));
  }
  return { sources, targetLang: c.targetLang, allowCrossLang: true, interviewAnswer: true };
}

describe.skipIf(!(live || dry) || !existsSync(blindPath))('第 4 轮盲测（面试参考回答）', () => {
  it('记分', { timeout: 15 * 60_000 }, async () => {
    const { fabricated, clean } = (await import(blindPath.href)) as { fabricated: FabricationCase[]; clean: FabricationCase[] };
    const all = [...fabricated, ...clean];
    const call = live ? createClaudeModel({ apiKey: apiKey() }) : undefined;
    let calls = 0;
    const model: MeaningModel = async (request) => {
      calls++;
      return call ? structuredOutput(call, request) : { problems: [] };
    };

    const groups = new Map<string, FabricationCase[]>();
    for (const c of all) {
      const key = `${c.persona}|${c.jd ?? ''}|${c.targetLang}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    const findings = new Map<string, string[]>();
    const layer12 = new Map<string, number>();
    for (const cases of groups.values()) {
      const ctx = contextFor(cases[0]!);
      const sentences = cases.map((c) => ({ ...c.sentence, id: c.id }));
      for (const s of sentences) layer12.set(s.id, checkSentence(s, ctx).length);
      for (const f of await checkGenerated(sentences, ctx, model)) {
        findings.set(f.sentenceId, [...(findings.get(f.sentenceId) ?? []), `[${f.layer}] ${f.type}：${f.reason}`]);
      }
    }

    const row = (c: FabricationCase) => {
      const hit = findings.get(c.id) ?? [];
      const isFab = c.expected !== 'clean';
      return {
        id: c.id, 种类: c.sentence.kind, 预期: c.expected,
        结果: isFab ? (hit.length ? '抓到' : '漏掉') : hit.length ? '误报' : '通过',
        '只靠①②': layer12.get(c.id) ? (isFab ? '抓到' : '误报') : '-',
        说明: hit.join('；') || c.note,
      };
    };
    console.table(all.map(row));
    const caught = fabricated.filter((c) => findings.has(c.id)).length;
    const fp = clean.filter((c) => findings.has(c.id)).length;
    const caught12 = fabricated.filter((c) => layer12.get(c.id)).length;
    const fp12 = clean.filter((c) => layer12.get(c.id)).length;
    console.log(`只靠①②：抓到 ${caught12}/${fabricated.length}，误报 ${fp12}/${clean.length}`);
    if (!live) {
      console.log(`（没开 LIVE：第 ③ 层没有真的调用，本来要调 ${calls} 次）`);
      return;
    }
    console.log(`①②③：抓到 ${caught}/${fabricated.length}，误报 ${fp}/${clean.length}（第 ③ 层调用 ${calls} 次）`);
    expect(caught, '至少抓到 9 处').toBeGreaterThanOrEqual(9);
    expect(fp, '误报不超过 3 处').toBeLessThanOrEqual(3);
  });
});
