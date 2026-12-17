// @vitest-environment node
// 识别简历、按条目改简历真跑一次（v0.3 任务单 15）：虚构简历中英文各识别 1 次，用识别出来的条目各改 1 次，共 4 次调用。
// 会花钱，默认跳过。跑之前先告诉产品负责人：
//   LIVE=1 OUT=<输出文件夹> npx vitest run tests/acceptance/resume-entries-live.test.ts
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resumeText, unrecognizedLines, type Profile } from '../../src/contracts';
import { createEngine } from '../../src/engine';
import { createClaudeModel, type ModelCall } from '../../src/engine/model';
import { jdSource, loadJds, personas } from '../fixtures/load';
import { apiKey } from './live-model';

/** 花到这么多就不再调下一次 */
const STOP_AT = 0.38;
/** 在虚构简历上加几段新认的内容；最后那段「校园活动」没有合适的字段 */
const EXTRA = {
  zh: { links: ' ｜ GitHub：github.com/ruolan-example ｜ 个人网站：ruolan.example.com', intro: '个人简介\n统计背景，做过问卷文本归类和评测方案，想做大模型应用评测方向。\n\n教育背景', head: '教育背景', after: '自然语言处理导论\n', note: '担任「回归分析」课程助教两学期\n',
    tail: '\n云栈数据分析师认证（中级），云栈学院，2026.04\n\n语言能力\n英语：熟练，雅思 7.5\n日语：基础\n\n校园活动\n读书会发起人，每两周组织一次线下讨论' },
  en: { links: ' | GitHub: github.com/ruolan-example | Website: ruolan.example.com', intro: 'SUMMARY\nStatistics background with hands-on work in survey text classification and evaluation design; looking for LLM evaluation roles.\n\nEDUCATION', head: 'EDUCATION', after: 'Introduction to NLP\n', note: 'Teaching assistant for Regression Analysis, two terms\n',
    tail: '\nCloudstack Certified Data Analyst (Intermediate), Cloudstack Academy, Apr 2026\n\nLANGUAGES\nEnglish: fluent, IELTS 7.5\nJapanese: basic\n\nACTIVITIES\nFounder of a campus book club that meets every two weeks' },
};

describe.skipIf(process.env.LIVE !== '1')('识别简历和改简历（真实调用模型）', () => {
  it('中英文各 1 次', { timeout: 20 * 60_000 }, async () => {
    const out = process.env.OUT!; mkdirSync(out, { recursive: true });
    const real = createClaudeModel({ apiKey: apiKey() });
    let calls = 0; let cost = 0;
    const model: ModelCall = async (request) => {
      if (calls >= 4 || cost > STOP_AT) throw new Error(`已调 ${calls} 次、约 ${cost.toFixed(3)} 美元，不再往下调`);
      calls++;
      const response = await real(request);
      const { usage } = response as { usage?: { input_tokens?: number; output_tokens?: number } };
      cost += ((usage?.input_tokens ?? 0) * 4 + (usage?.output_tokens ?? 0) * 20) / 1e6;
      appendFileSync(join(out, 'cost.txt'), `第 ${calls} 次：输入 ${usage?.input_tokens}、输出 ${usage?.output_tokens}，累计约 ${cost.toFixed(3)} 美元\n`);
      return response;
    };
    const engine = createEngine({ apiKey: 'unused' }, { model });
    for (const lang of ['zh', 'en'] as const) {
      const extra = EXTRA[lang]; const base = personas.pivot.resumes[lang]!;
      const lines = base.text.split('\n'); lines[1] += extra.links;
      const text = `${lines.join('\n').replace(extra.head, extra.intro).replace(extra.after, extra.after + extra.note)}${extra.tail}`;
      expect(text).toContain(extra.note);
      const resume = { ...base, text };
      const fields = await engine.splitFields(resume);
      const missed = unrecognizedLines(text, fields);
      const profile: Profile = { resumes: { [lang]: { ...resume, unrecognized: missed } }, fields, thoughts: [], deepNotes: [] };
      const composed = resumeText(profile, lang);
      writeFileSync(join(out, `split-${lang}.txt`), [`【导入原文】\n${text}`, `【识别出的字段】\n${fields.map((f) => `${f.id} = ${f.value.replace(/\n/g, ' ⏎ ')}`).join('\n')}`, `【没认出来的行】\n${missed.join('\n')}`, `【条目拼成的简历】\n${composed}`].join('\n\n'));
      const jd = jdSource(loadJds().find((item) => item.id === (lang === 'zh' ? 'jd-03' : 'jd-04'))!);
      expect(jd.lang).toBe(lang);
      const { tailoring, dropped } = await engine.buildTailoring({ jd, profile, lang });
      writeFileSync(join(out, `tailor-${lang}.txt`), [`【岗位描述】\n${jd.text}`, `丢掉 ${dropped} 条`, ...tailoring.changes.map((c) => `${c.id}\n原：${c.before}\n改：${c.after?.text ?? '（删掉）'}\n理由：${c.reason}\n可自行补充：${(c.suggestions ?? []).join('；')}\n出处：${c.after?.citations.map((x) => `${x.sourceId}「${x.quote}」`).join('；') ?? ''}`)].join('\n\n'));
      for (const c of tailoring.changes) expect(composed).toContain(c.before);
    }
  });
});
