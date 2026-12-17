import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { algo } from '../../tests/fixtures/personas/algo';
import { eng } from '../../tests/fixtures/personas/eng';
import { data } from '../../tests/fixtures/personas/data';
import { createEngine } from './index';
import { NO_DIGITS_WARNING, pdfWarnings } from './resume';

// Node has no Web Worker: let PDF.js use its real parser in its Node fallback.
// Production still uses Vite's emitted worker URL from resume.ts.
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href,
}));

const engine = createEngine({ apiKey: '' });
const compact = (text: string) => text.replace(/\s/gu, '');

async function fixture(fileName: string): Promise<ArrayBuffer> {
  const bytes = await readFile(new URL(`../../tests/fixtures/resumes/${fileName}`, import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Read expectations from the original persona, including every education/job/project heading. */
function headings(text: string): string[] {
  const lines = text.split('\n').filter((line) => line.trim());
  const out = [lines[0]!];
  let inSection = false;
  for (const line of lines.slice(1)) {
    if (/^(教育背景|实习经历|项目经历|EDUCATION|EXPERIENCE|PROJECTS)$/.test(line)) {
      inSection = true;
    } else if (/^(专业技能|获奖情况|SKILLS|AWARDS)$/.test(line)) {
      inSection = false;
    } else if (inSection && !line.startsWith('-') && !line.startsWith('GPA')) {
      out.push(line);
    }
  }
  return out;
}

describe('extractResumeText：真实虚构简历文件，不调用模型', () => {
  for (const [id, profile] of Object.entries({ algo, eng, data })) {
    for (const lang of ['zh', 'en'] as const) {
      for (const origin of ['docx', 'pdf'] as const) {
        it(`${id}.${lang}.${origin} 保留姓名、学校、每段实习和项目标题`, async () => {
          const fileName = `${id}.${lang}.${origin}`;
          const bytes = await fixture(fileName);
          const result = await engine.extractResumeText({ data: bytes, fileName, lang });
          for (const heading of headings(profile.resumes[lang]!.text)) {
            expect(compact(result.text), heading).toContain(compact(heading));
            if (lang === 'en') {
              expect(result.text.replace(/\s+/gu, ' '), heading).toContain(heading.replace(/\s+/gu, ' '));
            }
          }
          expect(result).toMatchObject({ origin, fileName, lang });
          if (origin === 'docx') expect(result.text).not.toMatch(/\n\s*\n/u);
          expect(new Date(result.importedAt).toISOString()).toBe(result.importedAt);
          expect(bytes.byteLength).toBeGreaterThan(0);
          expect(result.warnings).toEqual(origin === 'pdf' ? ['PDF 的文字顺序可能乱，请逐项核对'] : []);
        });
      }
    }
  }

  it('data.zh.pdf 提取后包含青禾数据，不残留部首字形', async () => {
    const result = await engine.extractResumeText({
      data: await fixture('data.zh.pdf'), fileName: 'data.zh.pdf', lang: 'zh',
    });
    expect(result.text).toContain('青禾数据');
    expect(result.text).not.toMatch(/[\u2e80-\u2fdf]/u);
  });

  it('PDF 里一个数字都读不出来（字体没带对照表，日期只剩「. - .」）时提醒换 Word，不去猜', () => {
    expect(pdfWarnings('陈一\n北辰大学\n硕士，主修软件工程\n.-.\n- 共有  个注册学生')).toContain(NO_DIGITS_WARNING);
    expect(pdfWarnings('陈一\n北辰大学 2024.09 - 2026.06')).not.toContain(NO_DIGITS_WARNING);
    expect(pdfWarnings('Chen Yi\nNorth Star University ２０２４')).not.toContain(NO_DIGITS_WARNING);
  });

  it('扫描件返回可读的错误', async () => {
    await expect(engine.extractResumeText({
      data: await fixture('scanned-like.pdf'), fileName: 'scanned-like.pdf', lang: 'zh',
    })).rejects.toThrow('这个文件里几乎没有文字，可能是扫描件，请上传 Word 或直接粘贴文字');
  });

  it.each(['resume.txt', 'resume.doc', 'resume'])('拒绝不支持的格式 %s', async (fileName) => {
    await expect(engine.extractResumeText({ data: new ArrayBuffer(0), fileName, lang: 'en' }))
      .rejects.toThrow('只支持 Word（.docx）或 PDF');
  });

  it.each(['docx', 'pdf'])('损坏的 %s 返回可读错误', async (extension) => {
    await expect(engine.extractResumeText({
      data: new ArrayBuffer(0), fileName: `broken.${extension}`, lang: 'zh',
    })).rejects.toThrow('无法读取这个文件');
  });

  it('扩展名不区分大小写', async () => {
    const result = await engine.extractResumeText({
      data: await fixture('eng.en.docx'), fileName: 'RESUME.DOCX', lang: 'en',
    });
    expect(result.origin).toBe('docx');
  });
});
