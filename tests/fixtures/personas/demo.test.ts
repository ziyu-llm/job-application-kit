// 录演示视频用的虚构人物顾清越：资料齐全、能排成预制简历，和别的虚构人物不撞。
import { describe, expect, it } from 'vitest';
import { FORM_INFO_KEYS, layoutResume, validateProfileField } from '../../../src/contracts';
import { fieldFoundInResume } from '../../../src/honesty';
import { personas } from '../load';
import { demo } from './demo';
import { pivot } from './pivot';

describe('演示人物顾清越', () => {
  it('中英文简历都是从 PDF 读的，带加粗和靠右，每行都认出来了', () => {
    for (const lang of ['zh', 'en'] as const) {
      const resume = demo.resumes[lang]!;
      expect(resume.origin, lang).toBe('pdf');
      expect(resume.marks?.length, lang).toBe(resume.text.split('\n').filter((l) => l.trim()).length);
      expect(resume.marks?.some((m) => m.right), lang).toBe(true);
      expect(resume.marks?.some((m) => m.bold?.length), lang).toBe(true);
      expect(resume.unrecognized, lang).toEqual([]);
      expect(layoutResume(demo, lang), lang).not.toBeNull();
    }
  });

  it('篇幅照真简历：中文两段实习、两个项目各 3 条，英文一段实习 4 条、三个项目', () => {
    const bullets = (lang: 'zh' | 'en') => demo.resumes[lang]!.text.split('\n').filter((l) => l.startsWith('- ')).length;
    expect(bullets('zh')).toBe(12);
    expect(bullets('en')).toBe(15);
  });

  it('字段合法，引用都能在对应语言的简历里逐字找到', () => {
    for (const f of demo.fields) {
      expect(validateProfileField(f).errors, f.id).toEqual([]);
      const langs = f.lang === 'shared' ? (['zh', 'en'] as const) : [f.lang];
      expect(langs.some((l) => fieldFoundInResume(f, demo.resumes[l]!.text)), `${f.id} 的引用在简历里找不到`).toBe(true);
    }
  });

  it('深度履历三种标法都用到，网申常用资料每项都填了', () => {
    expect([...new Set(demo.deepNotes.flatMap((n) => n.items.map((i) => i.ownership)))].sort()).toEqual(['mine', 'participated', 'team']);
    for (const key of FORM_INFO_KEYS) expect(demo.formInfo?.[key]?.trim(), key).toBeTruthy();
  });

  it('人名、学校、公司和别的虚构人物都不撞', () => {
    const mine = [demo.resumes.zh!.text, demo.resumes.en!.text].join('\n');
    for (const [id, p] of [...Object.entries(personas), ['pivot', pivot] as const]) {
      const theirs = p.fields.filter((f) => ['name', 'school', 'company'].includes(f.key)).map((f) => f.value);
      for (const word of theirs) expect(mine.includes(word), `${id}：${word}`).toBe(false);
    }
  });
});
