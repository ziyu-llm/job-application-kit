import { browser } from 'wxt/browser';
import { applyUrlOf, groupOf, progressOf, type Job } from '../../contracts';
import { updateJobs } from '../../storage';
import { rememberApplyTab } from '../../storage/apply-tabs';

/** 打开投递页，记下是哪个标签页：回到那一页就知道在填哪个岗位。调用前先确认链接能用（applyUrlOf、isHttpUrl） */
export async function openApplyPage(job: Job): Promise<void> {
  const tab = await browser.tabs.create({ url: applyUrlOf(job)!.trim() });
  if (tab?.id !== undefined) await rememberApplyTab(job.id, tab.id);
  if (groupOf(job) === 'todo') await updateJobs([job.id], latest => { const now = progressOf(latest); return now.applyOpenedAt ? latest : { ...latest, progress: { ...now, applyOpenedAt: new Date().toISOString() } }; });
}
