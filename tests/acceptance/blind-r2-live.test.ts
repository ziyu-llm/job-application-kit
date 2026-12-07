// @vitest-environment node
// 第 2 轮盲测记分（docs/tech.md 第 5 节）：①②③ 三层合起来，没见过的题至少抓到 9/10，误报不超过 3 处。
// 第 ③ 层要真实调用模型，会花钱，所以默认跳过。跑之前先告诉产品负责人，然后：
//   LIVE=1 npx vitest run tests/acceptance/blind-r2-live.test.ts --silent=false
// （一定要带 --silent=false：这个版本的 Vitest 默认不打印通过的测试的输出，不带就看不到记分表）
// key 从 .env 读，不打印。和产品里一样：同一份资料 + 同一个 JD 的句子合并成一次第 ③ 层调用。
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createClaudeModel, structuredOutput } from '../../src/engine/model';
import { type MeaningModel, checkGenerated, checkSentence } from '../../src/honesty';
import type { FabricationCase } from '../fixtures/fabrications/cases';
import { contextFor } from '../fixtures/load';

const live = process.env.LIVE === '1';
const blindPath = new URL('../fixtures/fabrications/blind-r2.ts', import.meta.url);

function apiKey(): string {
  const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
  const key = env.match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('.env 里没有 ANTHROPIC_API_KEY');
  return key;
}

describe.skipIf(!live || !existsSync(blindPath))('第 2 轮盲测（①②③，真实调用模型）', () => {
  it('记分', { timeout: 15 * 60_000 }, async () => {
    const { fabricated, clean } = (await import(blindPath.href)) as { fabricated: FabricationCase[]; clean: FabricationCase[] };
    const all = [...fabricated, ...clean];
    const call = createClaudeModel({ apiKey: apiKey() });
    let calls = 0;
    const model: MeaningModel = (request) => {
      calls++;
      return structuredOutput(call, request);
    };

    // 同一份资料、同一个 JD、同一种语言的句子合并成一次调用
    const groups = new Map<string, FabricationCase[]>();
    for (const c of all) {
      const key = `${c.persona}|${c.jd ?? ''}|${c.targetLang}|${c.allowCrossLang ? 1 : 0}`;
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
        id: c.id, 预期: c.expected,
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
    console.log(`①②③：抓到 ${caught}/${fabricated.length}，误报 ${fp}/${clean.length}（第 ③ 层调用 ${calls} 次）`);
    console.log(`只靠①②：抓到 ${caught12}/${fabricated.length}，误报 ${fp12}/${clean.length}`);

    expect(caught, '至少抓到 9 处').toBeGreaterThanOrEqual(9);
    expect(fp, '误报不超过 3 处').toBeLessThanOrEqual(3);
  });
});
