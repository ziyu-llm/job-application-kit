import { describe, expect, it } from 'vitest';
import type { Profile } from '../contracts';
import { eng } from '../../tests/fixtures/personas/eng';
import { mergeProfile } from './merge-profile';

const thought = (id: string, text: string) => ({ id, lang: 'zh' as const, topic: 'strength' as const, title: '', text });

describe('两个主页面同时改个人资料', () => {
  it('各改一处：两处都留下', () => {
    const base: Profile = { ...eng, formInfo: { gender: '女' } };
    const mine: Profile = { ...base, formInfo: { gender: '女', hukou: '虚构市' }, fields: base.fields.map((f, i) => (i === 0 ? { ...f, value: '这边改的' } : f)) };
    const latest: Profile = { ...base, formInfo: { gender: '男' }, fields: base.fields.map((f, i) => (i === 1 ? { ...f, value: '那边改的' } : f)), thoughts: [...base.thoughts, thought('there', '那边加的')] };
    const out = mergeProfile(base, mine, latest);
    expect(out.formInfo).toEqual({ gender: '男', hukou: '虚构市' });
    expect(out.fields.slice(0, 2).map(f => f.value)).toEqual(['这边改的', '那边改的']);
    expect(out.thoughts.map(t => t.id)).toContain('there');
    expect(out.deepNotes).toEqual(base.deepNotes);
  });
  it('同一项两边都改了：以后存的为准；这边删的真的删掉，那边删的也不会回来', () => {
    const base: Profile = { ...eng, thoughts: [thought('a', '1'), thought('b', '1'), thought('c', '1')] };
    const mine = { ...base, thoughts: [thought('a', '这边'), thought('c', '1')] };
    const latest = { ...base, thoughts: [thought('a', '那边'), thought('b', '1')] };
    expect(mergeProfile(base, mine, latest).thoughts).toEqual([thought('a', '这边')]);
  });
  it('同一段深度履历两边各加一件事：两件都在', () => {
    const note = eng.deepNotes[0]!;
    const add = (id: string) => ({ ...eng, deepNotes: eng.deepNotes.map((n, i) => (i ? n : { ...n, items: [...n.items, { ...note.items[0]!, id, text: id }] })) });
    expect(mergeProfile(eng, add('mine'), add('there')).deepNotes[0]!.items.map(i => i.id)).toEqual([...note.items.map(i => i.id), 'mine', 'there']);
  });
  it('那边删掉整份简历、这边没动简历：删掉的不会回来', () => {
    const latest: Profile = { ...eng, resumes: { en: eng.resumes.en } };
    expect(mergeProfile(eng, { ...eng, formInfo: { hukou: '虚构市' } }, latest).resumes.zh).toBeUndefined();
  });
});
