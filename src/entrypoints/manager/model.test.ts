import { describe, expect, it } from 'vitest';
import { eng } from '../../../tests/fixtures/personas/eng';
import { profileToSources } from '../../contracts';
import { deleteResume, replaceResume, replaceFields, fieldProblems } from './model';

describe('资料编辑与出处', () => {
  it('替换中文简历清理中文和共用字段，保留英文、想法和深度履历', () => {
    const next = replaceResume(eng, { ...eng.resumes.zh!, importedAt: new Date().toISOString() });
    expect(next.fields.every(f => f.lang === 'en')).toBe(true);
    expect(next.resumes.en).toEqual(eng.resumes.en);
    expect(next.thoughts).toEqual(eng.thoughts);
    expect(next.deepNotes).toEqual(eng.deepNotes);
    expect(eng.fields).toHaveLength(4);
  });
  it('拆分过滤无依据字段，新字段不加 confirmed 并直接可引用', () => {
    const { confirmed: _old, ...field } = eng.fields[0]!;
    const next = replaceFields(eng, eng.resumes.zh!, [{ ...field, userEdited: true }, { ...field, id: 'bad', value: '简历里没有的值' }]);
    expect(next.fields.find(f => f.id === field.id)).not.toHaveProperty('confirmed');
    expect(next.fields.find(f => f.id === field.id)).not.toHaveProperty('userEdited');
    expect(next.fields.find(f => f.id === 'bad')).toBeUndefined();
    expect(profileToSources(next).some(s => s.id === `field:${field.id}`)).toBe(true);
    expect(next.fields.find(f => f.lang === 'en')).toBeDefined();
  });
  it('共用字段可从任一语言原文核实，无依据的改动显示核对提示', () => {
    expect(fieldProblems(eng, eng.fields[2]!)).toEqual([]);
    expect(fieldProblems(eng, { ...eng.fields[0]!, value: '简历里没有的值' })).not.toEqual([]);
  });
});

it.each(['zh', 'en'] as const)('删除 %s 简历只删除同语言字段，保留 shared 和其他资料', lang => {
  const next = deleteResume(eng, lang);
  expect(next.resumes[lang]).toBeUndefined();
  expect(next.fields).toEqual(eng.fields.filter(f => f.lang !== lang));
  expect(next.fields.some(f => f.lang === 'shared')).toBe(true);
  expect(next.thoughts).toEqual(eng.thoughts); expect(next.deepNotes).toEqual(eng.deepNotes);
  expect(eng.resumes[lang]).toBeDefined();
});
