// @vitest-environment node
// 第 4 轮端到端实测（docs/acceptance/v0.1/round-4.md 完成标准第 7 条）：虚构简历 + 虚构岗位 + 虚构面经，真实生成一份面试准备包。
// 会花钱，默认跳过。跑之前先告诉产品负责人（一份准备包最多 9 次模型调用）：
//   LIVE=1 E2E_RUNS=zh,en E2E_OUT=<输出文件> [E2E_PACK_OUT=<目录>] npx vitest run tests/acceptance/e2e-r4-live.test.ts --silent=false
// E2E_PACK_OUT 给了就把每份准备包和检查结果存成 <目录>/<run>.pack.json（拿来做截图用的演示数据；放 private/，不进仓库）。
// v0.2 任务单 14 起每道题可能有几版回答，输出里按版列出用的经历、思路和回答，并记下输入 token 数算钱。
// E2E_RUNS 不写就两份都跑：zh = 中文岗位 + 2 篇面经 + 2 条差距；en = 英文岗位，不收面经（只靠岗位描述和差距出题）。
// 同时记下每次调用的输出 token 数，看离 16000 的上限还有多远。key 从 .env 读，不打印。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type CheckFinding,
  ANSWER_KIND_LABELS, answerVersions, BASIS_LABELS, INTERVIEW_MAX_QUESTIONS, interviewSources, mockInterviewPrompt,
  type SourcedSentence,
} from '../../src/contracts';
import { createEngine } from '../../src/engine';
import { createClaudeModel, type ModelCall } from '../../src/engine/model';
import { containsQuote } from '../../src/honesty';
import { profile, RUNS } from '../fixtures/e2e-r4';

const live = process.env.LIVE === '1';

function apiKey(): string {
  const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
  const key = env.match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('.env 里没有 ANTHROPIC_API_KEY');
  return key;
}

describe.skipIf(!live)('第 4 轮端到端实测（真实调用模型）', () => {
  it('面试准备包', { timeout: 30 * 60_000 }, async () => {
    const real = createClaudeModel({ apiKey: apiKey() });
    const usage: { kind: string; input: number; output: number; seconds: number }[] = [];
    const model: ModelCall = async (req) => {
      const keys = Object.keys(req.schema.properties ?? {});
      const kind = keys.includes('questions') ? '出题' : keys.includes('answers') ? '写回答' : '第③层检查';
      const start = Date.now();
      const res = await real(req);
      const used = (res as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
      usage.push({ kind, input: used?.input_tokens ?? -1, output: used?.output_tokens ?? -1, seconds: Math.round((Date.now() - start) / 1000) });
      return res;
    };
    const engine = createEngine({ apiKey: 'unused' }, { model });
    const lines: string[] = [];
    const say = (s = '') => lines.push(s);
    const fmt = (fs: CheckFinding[]) => fs.map((f) => `      ⛔ [第${f.layer}层 ${f.type}] ${f.reason}`);
    let badBasis = 0;
    let layer1 = 0;

    for (const name of (process.env.E2E_RUNS ?? 'zh,en').split(',').map((s) => s.trim()).filter(Boolean)) {
      const run = RUNS[name];
      if (!run) throw new Error(`E2E_RUNS 里不认识「${name}」`);
      const from = usage.length;
      const { interviewPack: prep, findings, dropped } = await engine.buildInterviewPack({ jd: run.jd, notes: run.notes, gaps: run.gaps, profile, lang: run.lang });
      const sources = [...interviewSources(profile, run.lang).sources, run.jd, ...run.notes];
      const flagged = new Set(findings.map((f) => f.sentenceId));
      const sentences = prep.questions.flatMap((q) => answerVersions(q).flatMap((v) => v.answer));
      const multi = prep.questions.filter((q) => answerVersions(q).length > 1);
      say(`==================== ${name}：${prep.questions.length} 道题，丢掉 ${dropped} 道；${sentences.length} 句回答，被拦 ${flagged.size} 句；追问链 ${prep.drillDowns.length} 条`);
      say(`依据：${(['interview_note', 'jd', 'gap'] as const).map((k) => `${BASIS_LABELS[k]} ${prep.questions.filter((q) => q.basis.kind === k).length}`).join('，')}`);
      say(`句子：${(['fact', 'general', 'company', 'gap'] as const).map((k) => `${ANSWER_KIND_LABELS[k] ?? '关于你'} ${sentences.filter((s) => s.kind === k).length}`).join('，')}；留空 ${sentences.filter((s) => s.placeholder !== null).length} 句`);
      say(`几版：${multi.length} 道题有多版（${multi.map((q) => `${q.id} ${answerVersions(q).length} 版`).join('，')}）`);
      say(`调用：${usage.slice(from).map((u) => `${u.kind} 输入 ${u.input} / 输出 ${u.output} tokens / ${u.seconds}s`).join('；')}`);
      say();
      for (const q of prep.questions) {
        const basisSource = q.basis.kind === 'gap' ? undefined : sources.find((s) => s.id === q.basis.sourceId);
        const ok = q.basis.kind === 'gap' ? run.gaps.includes(q.basis.quote) : !!basisSource && basisSource.text.includes(q.basis.quote);
        if (!ok) badBasis++;
        say(`[${q.id}] ${q.question}`);
        say(`    依据（${BASIS_LABELS[q.basis.kind]}）：${q.basis.quote}${ok ? '' : ' ← 对不上'}`);
        say(`    出题时的思路：${q.outline.join(' → ')}`);
        const versions = answerVersions(q);
        const line = (indent: string, s: SourcedSentence) => {
          say(`${indent}${s.text}${ANSWER_KIND_LABELS[s.kind] ? `〔${ANSWER_KIND_LABELS[s.kind]}〕` : ''}`);
          for (const c of s.citations) {
            const src = sources.find((x) => x.id === c.sourceId);
            say(`${indent}    出处：${c.sourceId}「${c.quote}」${src && containsQuote(src.text, c.quote) ? '' : ' ← 原文找不到'}`);
          }
          lines.push(...fmt(findings.filter((f) => f.sentenceId === s.id)));
        };
        versions.forEach((v, i) => {
          say(`  --- 第 ${i + 1} 版`);
          if (v.experience) line('    用的经历：', v.experience);
          say('    思路：');
          v.outline.forEach((s) => line('      - ', s));
          if (!v.answer.length) say('    （没有生成参考回答）');
          say('    回答：');
          v.answer.forEach((s) => line('      · ', s));
        });
        say();
      }
      say('--- 追问链');
      for (const d of prep.drillDowns) {
        say(`  ${d.projectTitle}｜从「${d.basis.quote}」问起`);
        d.chain.forEach((step, i) => say(`    ${i + 1}. ${step}`));
      }
      layer1 += findings.filter((f) => f.layer === 1).length;
      if (process.env.E2E_PACK_OUT) {
        mkdirSync(process.env.E2E_PACK_OUT, { recursive: true });
        writeFileSync(`${process.env.E2E_PACK_OUT}/${name}.pack.json`, JSON.stringify({ jd: run.jd, notes: run.notes, gaps: run.gaps, interviewPack: prep, findings, dropped }, null, 2));
      }
      const prompt = mockInterviewPrompt({ company: '青禾智能', role: run.lang === 'zh' ? 'NLP 算法工程师' : 'Machine Learning Engineer, NLP', jd: run.jd, interviewNotes: run.notes, interviewPack: prep }, profile);
      say(`--- 模拟面试提示词：${prompt?.length ?? 0} 字`);
      say();
      expect(prep.questions.length, '至少出了几道题').toBeGreaterThan(0);
      expect(prep.questions.length).toBeLessThanOrEqual(INTERVIEW_MAX_QUESTIONS);
    }
    const input = usage.reduce((n, u) => n + u.input, 0);
    const output = usage.reduce((n, u) => n + u.output, 0);
    say(`模型调用 ${usage.length} 次；输入共 ${input}、输出共 ${output} tokens（按 docs/tech.md 的每百万输入 4 美元、输出 20 美元约 ${((input * 4 + output * 20) / 1e6).toFixed(2)} 美元）；`
      + `单次输出最多 ${Math.max(...usage.map((u) => u.output))} tokens（上限 16000）；依据对不上 ${badBasis} 道；第 ① 层问题 ${layer1} 处`);
    const out = lines.join('\n');
    if (process.env.E2E_OUT) writeFileSync(process.env.E2E_OUT, out);
    console.log(out);
    expect(badBasis, '每道题的依据都要对得上原文').toBe(0);
  });
});
