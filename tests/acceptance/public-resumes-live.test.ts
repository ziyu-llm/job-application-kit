// @vitest-environment node
// 拿网上公开的简历走一遍：读 PDF → 识别（真调模型，每份 1 次）→ 照原文的段和行拼成简历（resumeOf）→ 排 PDF，看导出的和原件差多少。
// 每份一个文件夹，里面放 in.pdf，文件夹名带 .zh / .en 以外的都按 lang 文件判断（没有就看文字里有没有中文）。
// 识别结果存成 fields.json（模型原样返回的存成 raw.json，查哪一格被核对拦下），再跑一次不再调模型（删掉它才重新识别）。会花钱，默认跳过：
//   LIVE=1 DIR=private/public-resumes npx vitest run tests/acceptance/public-resumes-live.test.ts
// 公开简历和导出的结果只放在 private/（不提交）。
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { patchedCompiler, WASM_PATH } from '../../scripts/typst/compiler.mjs';
import { resumeOf, composedText, unrecognizedLines, type Lang, type Profile, type ProfileField } from '../../src/contracts';
import { createEngine } from '../../src/engine';
import { createClaudeModel, type ModelCall } from '../../src/engine/model';
import { typstDoc } from '../../src/resume-pdf/doc';
import { createTypesetter, type CompilerModule } from '../../src/resume-pdf/typeset';
import { apiKey } from './live-model';

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href,
}));

/** 花到这么多就不再调下一次 */
const STOP_AT = 1;

describe.skipIf(process.env.LIVE !== '1')('公开简历：识别后导出', () => {
  it('每份走一遍', { timeout: 30 * 60_000 }, async () => {
    const dir = resolve(process.env.DIR ?? 'private/public-resumes');
    const shell = join(dir, 'compiler.mjs'); writeFileSync(shell, patchedCompiler());
    const typeset = await createTypesetter(await import(/* @vite-ignore */ pathToFileURL(shell).href) as CompilerModule, readFileSync(WASM_PATH), async (file) => new Uint8Array(readFileSync(resolve('assets/typst/fonts', file))));
    let real: ModelCall | undefined; let cost = 0; let rawTo = '';
    const model: ModelCall = async (request) => {
      if (cost > STOP_AT) throw new Error(`已花约 ${cost.toFixed(3)} 美元，不再往下调`);
      real ??= createClaudeModel({ apiKey: apiKey() });
      const response = await real(request);
      const { usage } = response as { usage?: { input_tokens?: number; output_tokens?: number } };
      cost += ((usage?.input_tokens ?? 0) * 4 + (usage?.output_tokens ?? 0) * 20) / 1e6;
      if (rawTo) writeFileSync(rawTo, response.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
      appendFileSync(join(dir, 'cost.txt'), `输入 ${usage?.input_tokens}、输出 ${usage?.output_tokens}，累计约 ${cost.toFixed(3)} 美元\n`);
      return response;
    };
    const engine = createEngine({ apiKey: 'unused' }, { model });
    for (const name of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'in.pdf'))).map((d) => d.name)) {
      const here = join(dir, name); const bytes = readFileSync(join(here, 'in.pdf'));
      const probe = await engine.extractResumeText({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), fileName: 'in.pdf', lang: 'zh' });
      const lang: Lang = existsSync(join(here, 'lang')) ? readFileSync(join(here, 'lang'), 'utf8').trim() as Lang : /[一-鿿]{4}/u.test(probe.text) ? 'zh' : 'en';
      const resume = { ...probe, lang };
      const saved = join(here, 'fields.json'); rawTo = join(here, 'raw.json');
      const fields: ProfileField[] = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')) : await engine.splitFields(resume);
      writeFileSync(saved, JSON.stringify(fields, null, 1));
      const missed = unrecognizedLines(resume.text, fields);
      const profile: Profile = { resumes: { [lang]: { ...resume, unrecognized: missed } }, fields, thoughts: [], deepNotes: [] };
      const composed = resumeOf(profile, lang);
      writeFileSync(join(here, 'out.pdf'), typeset(typstDoc(composed)));
      writeFileSync(join(here, 'report.txt'), [`【导入时的提示】\n${resume.warnings.join('\n')}`, `【读到的原文】\n${resume.text}`, `【识别出的字段】\n${fields.map((f) => `${f.id} = ${f.value.replace(/\n/g, ' ⏎ ')}`).join('\n')}`, `【没认出来的行】\n${missed.join('\n')}`, `【拼成的简历】\n${composedText(composed)}`].join('\n\n'));
      expect(composed.sections.length).toBeGreaterThan(0);
    }
  });
});
