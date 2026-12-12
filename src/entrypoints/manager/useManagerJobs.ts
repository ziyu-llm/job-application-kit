import { useEffect, useState } from 'react';
import { restoreBackup, type Job, type StoredData } from '../../contracts';
import { readJobs, readProfile, readRadar, readSettings, tryRadarRun, updateRadar, watchJobs, withJobsLock, writeJobs, writeProfile } from '../../storage';

export async function readManagerData(): Promise<StoredData> {
  const [profile, jobs, settings, radar] = await Promise.all([readProfile(), readJobs(), readSettings(), readRadar()]);
  return { profile, packs: jobs, settings, radar };
}

export async function restoreManagerBackup(backup: StoredData) {
  // 旧备份没有雷达数据，不碰雷达，正在查询也能导入
  if (!backup.radar) return restore(backup);
  const result = await tryRadarRun(() => restore(backup));
  if (!result.ran) throw new Error('正在查询新岗位，请等查询和评分结束后再导入。');
  return result.value;
}

function restore(backup: StoredData) {
  return withJobsLock(async () => {
    const current = await readManagerData();
    const restored = restoreBackup(current, backup);
    await writeProfile(restored.profile);
    let jobsWritten = false;
    try {
      await writeJobs(restored.packs);
      jobsWritten = true;
      // 旧备份没有雷达数据：本机已有的不动
      const { radar } = backup;
      if (radar) await updateRadar(() => radar);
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
