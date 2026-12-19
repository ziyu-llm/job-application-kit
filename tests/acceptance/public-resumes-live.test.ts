// @vitest-environment node
// 拿网上公开的简历走一遍：读 PDF → 对照页面整理（真调模型，每份 1 次，页面用 pdftoppm 画）→ 识别（真调模型，每份 1 次）→ 照原文的段和行拼成简历（resumeOf）→ 排 PDF，看导出的和原件差多少。
// 每份一个文件夹，里面放 in.pdf，文件夹名带 .zh / .en 以外的都按 lang 文件判断（没有就看文字里有没有中文）。
// 整理时模型回的原话存成 raw-tidy.json、识别结果存成 fields.json、整理好的简历（带加粗、靠右）存成 resume.json（模型原样返回的存成 raw.json，查哪一格被核对拦下），再跑一次不再调模型（删掉它才重新识别）。会花钱，默认跳过：
//   LIVE=1 DIR=private/public-resumes npx vitest run tests/acceptance/public-resumes-live.test.ts
// 只看整理这一步（不识别、不排版）加 ONLY=tidy。
// 公开简历和导出的结果只放在 private/（不提交）。
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { patchedCompiler, WASM_PATH } from '../../scripts/typst/compiler.mjs';
import { resumeOf, composedText, unrecognizedLines, type Lang, type Profile, type ProfileField } from '../../src/contracts';
import { createEngine } from '../../src/engine';
import { createClaudeModel, type ModelCall, type PageImage } from '../../src/engine/model';
import { typstDoc } from '../../src/resume-pdf/doc';
import { createTypesetter, type CompilerModule } from '../../src/resume-pdf/typeset';
import { apiKey } from './live-model';

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href,
}));

/** 花到这么多就不再调下一次 */
const STOP_AT = 3;

/** Node 里没有 canvas：用 pdftoppm 把每页画成和插件里一样大的图 */
function renderWith(pdf: string) {
  return async (): Promise<PageImage[]> => {
    const to = mkdtempSync(join(tmpdir(), 'pages-'));
    execFileSync('pdftoppm', ['-jpeg', '-scale-to', '1568', pdf, join(to, 'p')]);
    return readdirSync(to).sort().map((f) => ({ mediaType: 'image/jpeg' as const, data: readFileSync(join(to, f)).toString('base64') }));
  };
}

/** 原文里的词（一串汉字、一个外文词、一个数），拼成的简历里找不到的 */
function missing(original: string, composed: string): string[] {
  const flat = composed.replace(/\s/gu, '');
  return [...new Set(original.match(/\p{Script=Han}+|[\p{L}\p{N}][\p{L}\p{N}.@/:+%-]*/gu) ?? [])].filter((word) => !flat.includes(word));
}

describe.skipIf(process.env.LIVE !== '1')('公开简历：识别后导出', () => {
  it('每份走一遍', { timeout: 30 * 60_000 }, async () => {
    const dir = resolve(process.env.DIR ?? 'private/public-resumes');
    const shell = join(dir, 'compiler.mjs'); writeFileSync(shell, patchedCompiler());
    const typeset = await createTypesetter(await import(/* @vite-ignore */ pathToFileURL(shell).href) as CompilerModule, readFileSync(WASM_PATH), async (file) => new Uint8Array(readFileSync(resolve('assets/typst/fonts', file))));
    let real: ModelCall | undefined; let cost = 0; let rawTo = '';
    const model: ModelCall = async (request) => {
      // 整理这一步模型回的原话存着（raw-tidy.json），再跑直接用它，核对的规则改了也不用重新花钱
      const kept = rawTo.replace('raw.json', 'raw-tidy.json');
      if (request.images && existsSync(kept)) return { stop_reason: 'end_turn', content: [{ type: 'text', text: readFileSync(kept, 'utf8') }] };
      if (cost > STOP_AT) throw new Error(`已花约 ${cost.toFixed(3)} 美元，不再往下调`);
      real ??= createClaudeModel({ apiKey: apiKey() });
      const response = await real(request);
      const { usage } = response as { usage?: { input_tokens?: number; output_tokens?: number } };
      cost += ((usage?.input_tokens ?? 0) * 4 + (usage?.output_tokens ?? 0) * 20) / 1e6;
      if (rawTo) writeFileSync(request.images ? kept : rawTo, response.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
      appendFileSync(join(dir, 'cost.txt'), `输入 ${usage?.input_tokens}、输出 ${usage?.output_tokens}，累计约 ${cost.toFixed(3)} 美元\n`);
      return response;
    };
    let pdf = '';
    const engine = createEngine({ apiKey: 'unused' }, { model, renderPages: () => renderWith(pdf)() });
    for (const name of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'in.pdf'))).map((d) => d.name)) {
      const here = join(dir, name); const bytes = readFileSync(join(here, 'in.pdf'));
      const probe = await engine.extractResumeText({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), fileName: 'in.pdf', lang: 'zh' });
      const lang: Lang = existsSync(join(here, 'lang')) ? readFileSync(join(here, 'lang'), 'utf8').trim() as Lang : /[一-鿿]{4}/u.test(probe.text) ? 'zh' : 'en';
      pdf = join(here, 'in.pdf'); rawTo = join(here, 'raw.json');
      const resume = await engine.tidyResume({ resume: { ...probe, lang }, data: new ArrayBuffer(0) });
      writeFileSync(join(here, 'tidy.txt'), [`【整理前】\n${probe.text}`, `【整理后】\n${resume.text.split('\n').map((l, i) => `${l}${resume.marks?.[i]?.right ? `   ⟶ ${resume.marks[i]!.right}` : ''}${resume.marks?.[i]?.bold ? `   【粗：${resume.marks[i]!.bold!.join(' / ')}】` : ''}`).join('\n')}`, `【提示】\n${resume.warnings.join('\n')}`].join('\n\n'));
      if (process.env.ONLY === 'tidy') continue;
      const saved = join(here, 'fields.json');
      const fields: ProfileField[] = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')) : await engine.splitFields(resume);
      writeFileSync(saved, JSON.stringify(fields, null, 1));
      const missed = unrecognizedLines(resume.text, fields);
      const profile: Profile = { resumes: { [lang]: { ...resume, unrecognized: missed } }, fields, thoughts: [], deepNotes: [] };
      writeFileSync(join(here, 'resume.json'), JSON.stringify(profile.resumes[lang], null, 1));
      const composed = resumeOf(profile, lang);
      writeFileSync(join(here, 'out.pdf'), typeset(typstDoc(composed)));
      writeFileSync(join(here, 'report.txt'), [`【导入时的提示】\n${resume.warnings.join('\n')}`, `【读到的原文】\n${resume.text}`, `【识别出的字段】\n${fields.map((f) => `${f.id} = ${f.value.replace(/\n/g, ' ⏎ ')}`).join('\n')}`, `【没认出来的行】\n${missed.join('\n')}`, `【拼成的简历】\n${composedText(composed)}`, `【原文里有、简历上没印出来的字】\n${missing(resume.text, composedText(composed)).join(' ')}`].join('\n\n'));
      expect(composed.sections.length).toBeGreaterThan(0);
    }
  });
});
