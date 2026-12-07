import { useEffect, useState } from 'react';
import { restoreBackup, type CompanyPack, type StoredData } from '../../contracts';
import { readPacks, readProfile, readSettings, watchPacks, writePacks, writeProfile } from '../../storage';

export type UpdatePacks = (ids: readonly string[], update: (pack: CompanyPack) => CompanyPack | null) => Promise<void>;

let pending: Promise<void> = Promise.resolve();

function queuePackWrite<T>(work: () => Promise<T>) {
  const write = pending.then(work);
  pending = write.then(() => {}, () => {});
  return write;
}

export const updatePacks: UpdatePacks = (ids, update) => queuePackWrite(async () => {
  const before = await readPacks();
  const after = before.flatMap(pack => {
    const next = ids.includes(pack.id) ? update(pack) : pack;
    return next ? [next] : [];
  });
  if (before.length !== after.length || before.some((pack, index) => pack !== after[index])) await writePacks(after);
});

export async function readManagerData(): Promise<StoredData> {
  const [profile, packs, settings] = await Promise.all([readProfile(), readPacks(), readSettings()]);
  return { profile, packs, settings };
}

export function restoreManagerBackup(backup: StoredData) {
  return queuePackWrite(async () => {
    const current = await readManagerData();
    const restored = restoreBackup(current, backup);
    await writeProfile(restored.profile);
    try {
      await writePacks(restored.packs);
    } catch (problem) {
      try {
        await writeProfile(current.profile);
      } catch {
        throw new Error('岗位导入失败，个人资料也未能恢复，请重新打开管理页核对。');
      }
      throw problem;
    }
    return restored.profile;
  });
}

export function useManagerPacks() {
  const [packs, setPacks] = useState<CompanyPack[]>();
  const [packError, setPackError] = useState('');
  useEffect(() => {
    let active = true;
    let changed = false;
    const stop = watchPacks(next => {
      changed = true;
      if (active) { setPacks(next); setPackError(''); }
    });
    readPacks().then(next => { if (active && !changed) setPacks(next); })
      .catch(() => { if (active && !changed) setPackError('投递记录读取失败，请重新打开管理页。'); });
    return () => { active = false; stop(); };
  }, []);
  return { packs, packError };
}
