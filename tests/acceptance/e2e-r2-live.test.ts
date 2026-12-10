// @vitest-environment node
// 第 2 轮端到端实测（docs/acceptance/v0.1/round-2.md 完成标准第 4 条）：虚构简历 + 1 个中文岗位 + 1 个英文岗位，
// 真实跑一遍「我要投」：改动清单 + 2 道开放题，每次生成后都过三层检查。会花钱，默认跳过。跑之前先告诉产品负责人：
//   LIVE=1 E2E_OUT=<输出文件> npx vitest run tests/acceptance/e2e-r2-live.test.ts --silent=false
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type CheckFinding, countByUnit, openAnswerText, profileToSources } from '../../src/contracts';
import { createEngine } from '../../src/engine';
import { createClaudeModel, type ModelCall } from '../../src/engine/model';
import { containsQuote } from '../../src/honesty';
import { jdSource, loadJds, personas } from '../fixtures/load';

const live = process.env.LIVE === '1';

function apiKey(): string {
  const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
  const key = env.match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('.env 里没有 ANTHROPIC_API_KEY');
  return key;
}

const RUNS = [
  { jdId: 'jd-03', questions: [{ q: '自我评价', max: 200 }, { q: '为什么申请这家公司 / 这个岗位', max: 300 }] },
  { jdId: 'jd-04', questions: [{ q: 'Tell us about yourself', max: 800 }, { q: 'Why do you want to join this company?', max: 800 }] },
];

describe.skipIf(!live)('第 2 轮端到端实测（真实调用模型）', () => {
  it('我要投', { timeout: 20 * 60_000 }, async () => {
    const profile = personas.data;
    const real = createClaudeModel({ apiKey: apiKey() });
    let calls = 0;
    const model: ModelCall = (req) => { calls++; return real(req); };
    const engine = createEngine({ apiKey: 'unused' }, { model });
    const sources = profileToSources(profile);
    const lines: string[] = [];
    const say = (s = '') => lines.push(s);
    const fmt = (fs: CheckFinding[]) => fs.map((f) => `    ⛔ [第${f.layer}层 ${f.type}] ${f.reason}`);
    let notVerbatim = 0;
    let layer1 = 0;

    for (const run of RUNS) {
      const jdFixture = loadJds().find((j) => j.id === run.jdId)!;
      const jd = jdSource(jdFixture);
      say(`==================== ${jdFixture.company} · ${jdFixture.role}（${jd.lang === 'zh' ? '中文' : '英文'}）`);

      const t = await engine.buildTailoring({ jd, profile, lang: jd.lang });
      const resume = profile.resumes[jd.lang]!.text;
      say(`--- 改动清单：${t.tailoring.changes.length} 条，丢掉 ${t.dropped} 条，被拦 ${new Set(t.findings.map((f) => f.sentenceId)).size} 句`);
      for (const c of t.tailoring.changes) {
        if (!resume.includes(c.before)) notVerbatim++;
        say(`  [${c.id}] 原句：${c.before}`);
        say(`       改后：${c.after ? `${c.after.text}（${c.after.kind}）` : '建议删掉'}`);
        for (const cit of c.after?.citations ?? []) {
          const src = sources.find((s) => s.id === cit.sourceId) ?? (cit.sourceId === jd.id ? jd : undefined);
          say(`       出处：${cit.sourceId}「${cit.quote}」${src && containsQuote(src.text, cit.quote) ? '' : ' ← 原文找不到'}`);
        }
        say(`       理由：${c.reason}`);
        lines.push(...fmt(t.findings.filter((f) => f.sentenceId === c.after?.id)));
      }
      layer1 += t.findings.filter((f) => f.layer === 1).length;

      for (const { q, max } of run.questions) {
        const a = await engine.buildOpenAnswer({ jd, profile, lang: jd.lang, question: q, limit: { max, unit: 'chars' } });
        const text = openAnswerText(a.answer);
        say(`--- 开放题「${q}」：${countByUnit(text, 'chars')} / ${max} 字${a.answer.compressedFrom !== undefined ? `（压缩前 ${a.answer.compressedFrom}）` : ''}，${a.answer.sentences.length} 句，被拦 ${new Set(a.findings.map((f) => f.sentenceId)).size} 句`);
        for (const s of a.answer.sentences) {
          say(`  · ${s.text}（${s.kind}）`);
          for (const cit of s.citations) say(`      出处：${cit.sourceId}「${cit.quote}」`);
          lines.push(...fmt(a.findings.filter((f) => f.sentenceId === s.id)));
        }
        layer1 += a.findings.filter((f) => f.layer === 1).length;
      }
      say();
    }
    say(`模型调用 ${calls} 次；原句不是原文精确片段 ${notVerbatim} 条；第 ① 层问题 ${layer1} 处`);
    const out = lines.join('\n');
    if (process.env.E2E_OUT) writeFileSync(process.env.E2E_OUT, out);
    console.log(out);
    expect(notVerbatim, '改动清单的原句必须是简历原文的精确片段').toBe(0);
  });
});
