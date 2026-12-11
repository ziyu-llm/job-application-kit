import type { Job } from '../contracts';

export function newestJobsFirst(jobs: Job[]): Job[] {
  const time = (job: Job) => Date.parse(job.createdAt) || 0;
  return [...jobs].sort((a, b) => time(b) - time(a));
}

/** 忽略 JD 排版空白和全半角差异；URL 必须完全相同。空选区不参与查重。 */
export function findDuplicateJob(jobs: Job[], jd: { url?: string; text: string }): Job | undefined {
  const normalize = (text: string) => text.normalize('NFKC').replace(/\s+/gu, '');
  const text = normalize(jd.text);
  if (!text || !jd.url) return undefined;
  return jobs.find(job => {
    const previous = normalize(job.jd.text);
    return job.jd.url === jd.url && !!previous && (previous.includes(text) || text.includes(previous));
  });
}
