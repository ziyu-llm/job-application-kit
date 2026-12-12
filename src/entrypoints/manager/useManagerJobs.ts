import { useEffect, useState } from 'react';
import { restoreBackup, type Job, type StoredData } from '../../contracts';
import { readJobs, readProfile, readRadar, readSettings, watchJobs, writeJobs, writeProfile, writeRadar } from '../../storage';

export type UpdateJobs = (ids: readonly string[], update: (job: Job) => Job | null) => Promise<void>;

let pending: Promise<void> = Promise.resolve();

function queueJobWrite<T>(work: () => Promise<T>) {
  const write = pending.then(work);
  pending = write.then(() => {}, () => {});
  return write;
}

export const updateJobs: UpdateJobs = (ids, update) => queueJobWrite(async () => {
  const before = await readJobs();
  const after = before.flatMap(job => {
    const next = ids.includes(job.id) ? update(job) : job;
    return next ? [next] : [];
  });
  if (before.length !== after.length || before.some((job, index) => job !== after[index])) await writeJobs(after);
});

/** 加一个岗位；已经有同一个（same 说了算）就不加，返回 false。查重和写在同一次排队里，连点两下也只加一个 */
export const addJob = (job: Job, same: (existing: readonly Job[]) => boolean) => queueJobWrite(async () => {
  const all = await readJobs();
  if (same(all)) return false;
  await writeJobs([...all, job]);
  return true;
});

export async function readManagerData(): Promise<StoredData> {
  const [profile, jobs, settings, radar] = await Promise.all([readProfile(), readJobs(), readSettings(), readRadar()]);
  return { profile, packs: jobs, settings, radar };
}

export function restoreManagerBackup(backup: StoredData) {
  return queueJobWrite(async () => {
    const current = await readManagerData();
    const restored = restoreBackup(current, backup);
    await writeProfile(restored.profile);
    let jobsWritten = false;
    try {
      await writeJobs(restored.packs);
      jobsWritten = true;
      // 旧备份没有雷达数据：本机已有的不动
      if (backup.radar) await writeRadar(backup.radar);
    } catch (problem) {
      try {
        await writeProfile(current.profile);
        if (jobsWritten) await writeJobs(current.packs);
      } catch {
        throw new Error('导入失败，原来的资料也未能恢复，请重新打开管理页核对。');
      }
      throw problem;
    }
    return restored.profile;
  });
}

export function useManagerJobs() {
  const [jobs, setJobs] = useState<Job[]>();
  const [jobError, setJobError] = useState('');
  useEffect(() => {
    let active = true;
    let changed = false;
    const stop = watchJobs(next => {
      changed = true;
      if (active) { setJobs(next); setJobError(''); }
    });
    readJobs().then(next => { if (active && !changed) setJobs(next); })
      .catch(() => { if (active && !changed) setJobError('投递记录读取失败，请重新打开管理页。'); });
    return () => { active = false; stop(); };
  }, []);
  return { jobs, jobError };
}
