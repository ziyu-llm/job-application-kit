// @vitest-environment node
// 开放题「为什么申请」真跑一次（2026-12-12）：虚构简历 + 虚构岗位，中英文各 1 道，不给字数限制，看长短、要补的内容单独问没有。
// 会花钱，默认跳过。跑之前先告诉产品负责人：
// JD=jd-03 只跑中文那道。
//   LIVE=1 OUT=<输出文件> npx vitest run tests/acceptance/open-answer-live.test.ts
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countByUnit, openAnswerAsk, openAnswerBlanks, openAnswerText } from '../../src/contracts';
import { createEngine } from '../../src/engine';
import { createClaudeModel, type ModelCall } from '../../src/engine/model';
import { jdSource, loadJds, personas } from '../fixtures/load';
import { apiKey } from './live-model';

const RUNS = [
  { jdId: 'jd-03', question: '为什么申请这家公司？', unit: 'chars' as const },
  { jdId: 'jd-04', question: 'Why this company?', unit: 'words' as const },
];

describe.skipIf(process.env.LIVE !== '1')('开放题「为什么申请」（真实调用模型）', () => {
  it('没有字数限制时写得短，要补的不混在正文里', { timeout: 10 * 60_000 }, async () => {
    const real = createClaudeModel({ apiKey: apiKey() });
    let calls = 0; let input = 0; let output = 0;
    const model: ModelCall = async (request) => {
      calls++;
      const response = await real(request);
      const usage = (response as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
      input += usage?.input_tokens ?? 0; output += usage?.output_tokens ?? 0;
      return response;
    };
    const engine = createEngine({ apiKey: 'unused' }, { model });
    const lines: string[] = []; const blanks: string[] = [];
    for (const run of RUNS.filter((item) => !process.env.JD || item.jdId === process.env.JD)) {
      const fixture = loadJds().find((jd) => jd.id === run.jdId)!;
      const jd = jdSource(fixture);
      const { answer, findings } = await engine.buildOpenAnswer({ jd, profile: personas.data, lang: jd.lang, question: run.question, limit: null });
      const text = openAnswerText(answer);
      blanks.push(...openAnswerBlanks(answer));
      lines.push(`=== ${fixture.company} · ${fixture.role} · ${run.question}`, text,
        `--- ${countByUnit(text, run.unit)} ${run.unit === 'words' ? '词' : '字'}；要问的：${openAnswerAsk(answer) ?? '没有'}；被拦 ${findings.length} 处`,
        ...findings.map((f) => `    ${answer.sentences.find((s) => s.id === f.sentenceId)?.text} ← ${f.reason}`), '');
    }
    lines.push(`调用 ${calls} 次，输入 ${input}、输出 ${output} tokens，约 ${((input * 4 + output * 20) / 1e6).toFixed(3)} 美元`);
    console.log(lines.join('\n'));
    if (process.env.OUT) writeFileSync(process.env.OUT, lines.join('\n'));
    expect(blanks).toEqual([]);
  });
});
