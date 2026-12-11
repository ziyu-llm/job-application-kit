// 第 4 个虚构人物（数据科学硕士转 AI，演示数据用）资料齐全、自洽，和另外 3 个人物不撞。
import { describe, expect, it } from 'vitest';
import { FORM_INFO_KEYS, validateProfileField } from '../../../src/contracts';
import { checkProfileField } from '../../../src/honesty/check';
import { personas } from '../load';
import { pivot } from './pivot';

describe('第 4 个虚构人物：数据科学转 AI', () => {
  it('中英文简历都有', () => {
    expect(pivot.resumes.zh?.text.length).toBeGreaterThan(300);
    expect(pivot.resumes.en?.text.length).toBeGreaterThan(300);
  });

  it('字段合法，引用和字段值都能在对应语言的简历里逐字找到', () => {
    expect(pivot.fields.length).toBeGreaterThan(10);
    for (const f of pivot.fields) {
      expect(validateProfileField(f).errors, f.id).toEqual([]);
      const langs = f.lang === 'shared' ? (['zh', 'en'] as const) : [f.lang];
      const found = langs.some((l) => checkProfileField(f, pivot.resumes[l]!.text).length === 0);
      expect(found, `${f.id} 的引用在简历里找不到`).toBe(true);
    }
    for (const lang of ['zh', 'en'] as const) {
      const sections = new Set(pivot.fields.filter((f) => f.lang === lang).map((f) => f.section));
      expect([...sections].sort(), lang).toEqual(['award', 'basic', 'education', 'experience', 'project', 'skill']);
    }
  });

  it('深度履历每件事都标了是谁做的，三种标法都用到', () => {
    expect(pivot.deepNotes.length).toBeGreaterThanOrEqual(3);
    const owners = new Set(pivot.deepNotes.flatMap((n) => n.items.map((i) => i.ownership)));
    expect([...owners].sort()).toEqual(['mine', 'participated', 'team']);
    for (const n of pivot.deepNotes) {
      expect(n.items.length, n.id).toBeGreaterThan(0);
      // 深度履历只写中文
      for (const i of n.items) expect(i.text, `${n.id}/${i.id}`).toMatch(/[一-龥]/);
    }
  });

  it('想法：为什么做 AI、职业方向，中英文都有', () => {
    for (const topic of ['why_ai', 'career_direction'] as const) {
      for (const lang of ['zh', 'en'] as const) {
        expect(pivot.thoughts.some((t) => t.topic === topic && t.lang === lang), `${topic}/${lang}`).toBe(true);
      }
    }
  });

  it('网申常用资料每一项都填了', () => {
    for (const key of FORM_INFO_KEYS) expect(pivot.formInfo?.[key]?.trim(), key).toBeTruthy();
    expect(Object.keys(pivot.formInfo ?? {}).every((k) => (FORM_INFO_KEYS as readonly string[]).includes(k))).toBe(true);
  });

  it('人名、学校、公司和另外 3 个人物都不撞', () => {
    const mine = [pivot.resumes.zh!.text, pivot.resumes.en!.text].join('\n');
    for (const [id, p] of Object.entries(personas)) {
      if (p === pivot) continue;
      const theirs = [
        ...p.fields.filter((f) => ['name', 'school', 'company'].includes(f.key)).map((f) => f.value),
        ...p.deepNotes.map((n) => n.org).filter((o): o is string => !!o),
      ];
      for (const word of theirs) expect(mine.includes(word), `${id}：${word}`).toBe(false);
    }
  });
});
