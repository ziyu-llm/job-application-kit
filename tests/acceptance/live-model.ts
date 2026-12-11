// 真调模型的记分脚本共用：从 .env 读 key（不打印），记下每次第 ③ 层调用的 token 数，按 docs/tech.md 的价格算花了多少钱。
import { readFileSync } from 'node:fs';
import { createClaudeModel, structuredOutput } from '../../src/engine/model';
import type { MeaningModel } from '../../src/honesty';

/** 每百万 token 的价格（美元），和 e2e-r4-live 一样 */
const PRICE = { input: 4, output: 20 };

export function apiKey(): string {
  const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
  const key = env.match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('.env 里没有 ANTHROPIC_API_KEY');
  return key;
}

export function meteredModel(): { model: MeaningModel; summary: () => string } {
  const call = createClaudeModel({ apiKey: apiKey() });
  const usage: { input: number; output: number }[] = [];
  const model: MeaningModel = (request) =>
    structuredOutput(async (req) => {
      const res = await call(req);
      const used = (res as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
      usage.push({ input: used?.input_tokens ?? 0, output: used?.output_tokens ?? 0 });
      return res;
    }, request);
  const summary = () => {
    const input = usage.reduce((n, u) => n + u.input, 0);
    const output = usage.reduce((n, u) => n + u.output, 0);
    const dollars = (input * PRICE.input + output * PRICE.output) / 1e6;
    return `第 ③ 层调用 ${usage.length} 次：输入 ${input}、输出 ${output} tokens，约 ${dollars.toFixed(3)} 美元`
      + `（每次：${usage.map((u) => `${u.input}/${u.output}`).join('，')}）`;
  };
  return { model, summary };
}
