import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { STORAGE_KEYS, type CompanyPack } from '../contracts';
import { eng } from '../../tests/fixtures/personas/eng';
import { emptyProfile, readProfile, writeProfile, readPacks, writePacks, watchPacks, readSettings, writeSettings } from './index';

beforeEach(() => fakeBrowser.reset());
describe('本地资料存储', () => {
  it('无数据时返回空默认值，每次读取得到独立对象', async () => {
    expect(await readProfile()).toEqual(emptyProfile());
    expect(await readPacks()).toEqual([]);
    expect(await readSettings()).toEqual({ apiKey: null });
    const profile = await readProfile(); profile.thoughts.push(eng.thoughts[0]!);
    expect((await readProfile()).thoughts).toEqual([]);
  });
  it('使用约定的 local key 读写三类数据，重读不丢失', async () => {
    const pack: CompanyPack = { id: 'fixture', company: '', role: '', lang: 'zh', jd: { id: 'jd:fixture', kind: 'jd', lang: 'zh', text: '' }, interviewNotes: [], stage: 'collected', createdAt: '2026-11-19T00:00:00Z', findings: [], confirmedFindings: [] };
    await writeProfile(eng); await writePacks([pack]); await writeSettings({ apiKey: null });
    expect(await readProfile()).toEqual(eng);
    expect(await readPacks()).toEqual([pack]);
    expect(await readSettings()).toEqual({ apiKey: null });
    const stored = await fakeBrowser.storage.local.get();
    expect(stored[STORAGE_KEYS.profile.replace('local:', '')]).toEqual(eng);
    expect(Object.keys(stored).sort()).toEqual(['packs', 'profile', 'settings']);
  });
});

it('userEdited 随 ProfileField 原样保存、读取，不需要独立元数据', async () => {
  const profile = { ...eng, fields: [{ ...eng.fields[0]!, value: '用户更正的名字', confirmed: true, userEdited: true }] };
  await writeProfile(profile);
  expect(await readProfile()).toEqual(profile);
  expect((await fakeBrowser.storage.local.get('profile')).profile).toEqual(profile);
});

it('忽略旧 _uiFieldEdits，不转换成 userEdited；保存后清除旧键', async () => {
  await fakeBrowser.storage.local.set({ profile: { ...eng, _uiFieldEdits: { [eng.fields[0]!.id]: '旧 token' } } });
  const profile = await readProfile();
  expect(profile).toEqual(eng);
  expect(profile.fields[0]?.userEdited).toBeUndefined();
  expect(profile).not.toHaveProperty('_uiFieldEdits');
  await writeProfile(profile);
  expect((await fakeBrowser.storage.local.get('profile')).profile).toEqual(eng);
});

it('公司包订阅接收写入和清空，忽略其他 key，取消后不再通知', async () => {
  const callback = vi.fn();
  const unsubscribe = watchPacks(callback);
  const pack: CompanyPack = { id: 'watched', company: '', role: '', lang: 'zh', jd: { id: 'jd:watched', kind: 'jd', lang: 'zh', text: '' }, stage: 'collected', createdAt: '', interviewNotes: [], findings: [], confirmedFindings: [] };
  try {
    await writeProfile(eng);
    expect(callback).not.toHaveBeenCalled();
    await writePacks([pack]);
    expect(callback).toHaveBeenLastCalledWith([pack]);
    await fakeBrowser.storage.local.remove('packs');
    expect(callback).toHaveBeenLastCalledWith([]);
    const count = callback.mock.calls.length;
    unsubscribe();
    await writePacks([pack]);
    expect(callback).toHaveBeenCalledTimes(count);
  } finally { unsubscribe(); }
});
