import { useEffect, useState } from 'react';
import { restoreBackup, type Job, type StoredData } from '../../contracts';
import { readJobs, readProfile, readRadar, readResumeFiles, readSettings, readTodos, tryRadarRun, watchJobs, withJobsLock, writeRestored } from '../../storage';
import { withLock } from '../../storage/lock';

export async function readManagerData(): Promise<StoredData> {
  const [profile, jobs, settings, radar, todos] = await Promise.all([readProfile(), readJobs(), readSettings(), readRadar(), readTodos()]);
  return { profile, packs: jobs, settings, radar, ...(todos ? { todos } : {}) };
}

/** 导出备份用的全部内容。和改岗位、改资料用同一把锁：读到一半别处换了定稿、清掉旧文件，备份里的记录和文件也对得上 */
export const readBackupData = (): Promise<StoredData> => withJobsLock(() => withLock('profile', async () => {
  const data = await readManagerData();
  return { ...data, files: await readResumeFiles(data.profile, data.packs) };
}));

export async function restoreManagerBackup(backup: StoredData) {
  // 旧备份没有雷达数据，不碰雷达，正在查询也能导入
  if (!backup.radar) return restore(backup);
  const result = await tryRadarRun(() => restore(backup));
  if (!result.ran) throw new Error('正在查询新岗位，请等查询和评分结束后再导入。');
  return result.value;
}

function restore(backup: StoredData) {
  return withJobsLock(async () => {
    const restored = restoreBackup(await readManagerData(), backup);
    await writeRestored(restored.profile, restored.packs, backup.radar, backup.files, backup.todos);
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
      .catch(() => { if (active && !changed) setJobError('投递记录读取失败，请重新打开主页面。'); });
    return () => { active = false; stop(); };
  }, []);
  return { jobs, jobError };
}
