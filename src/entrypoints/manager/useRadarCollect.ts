// 「新岗位」页的「收进来」（任务单 10）：岗位进「我的投递」的「待投递」，再生成完整的匹配度，和在网页上用侧边栏收进来一样。
// 状态放在管理页最外层：匹配度要生成几十秒，这中间切到别的页面再回来，还看得到在生成。
import { useState } from 'react';
import { NoResumeError, NO_RESUME_MESSAGE, sourceId, textLang, type EngineApi, type EngineOptions, type Job, type RadarJob } from '../../contracts';
import { collectedFrom } from '../../radar';
import { readProfile, readSettings } from '../../storage';
import { matchJob } from '../sidepanel/model';
import { addJob, updateJobs } from './useManagerJobs';

/** 雷达岗位变成「我的投递」里的岗位。text 是岗位描述全文 */
export function jobFromRadar(radarJob: RadarJob, text: string, id: string, createdAt: string): Job {
  const lang = textLang(text);
  return {
    id, company: radarJob.company, role: radarJob.title, lang,
    jd: { id: sourceId.jd(id), kind: 'jd', lang, text, url: radarJob.url },
    interviewNotes: [], stage: 'collected', createdAt, findings: [], confirmedFindings: [],
  };
}

export interface RadarCollectError { saved: boolean; text: string }

export interface RadarCollect {
  /** 正在收、正在生成匹配度的雷达岗位 id */
  working: readonly string[];
  /** 雷达岗位 id → 出了什么错。saved = 岗位已经收进来了，只是匹配度没生成成功 */
  errors: Readonly<Record<string, RadarCollectError>>;
  collect: (radarJob: RadarJob, text: string | undefined) => Promise<void>;
}

export function useRadarCollect(engineFactory: (opts: EngineOptions) => EngineApi): RadarCollect {
  const [working, setWorking] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, RadarCollectError>>({});

  async function collect(radarJob: RadarJob, text: string | undefined) {
    const fail = (text: string, saved = false) => setErrors(current => ({ ...current, [radarJob.id]: { saved, text } }));
    if (!text?.trim()) { fail('这个岗位的描述还没拉到，先点「查询近 14 天发布的岗位」。'); return; }
    const job = jobFromRadar(radarJob, text, crypto.randomUUID(), new Date().toISOString());
    try {
      if (!await addJob(job, existing => !!collectedFrom(radarJob, existing))) return;
    } catch {
      fail('没收进来，请重试。');
      return;
    }
    setWorking(current => [...current, radarJob.id]);
    setErrors(({ [radarJob.id]: _old, ...rest }) => rest);
    try {
      const [profile, settings] = await Promise.all([readProfile(), readSettings()]);
      if (!settings.apiKey) throw new Error('还没有填 API key。');
      const { match } = await matchJob(job, profile, engineFactory({ apiKey: settings.apiKey }));
      // 只补匹配度：生成的几十秒里，用户可能已经在别处改了这个岗位
      await updateJobs([job.id], latest => ({ ...latest, match }));
    } catch (problem) {
      fail(problem instanceof NoResumeError ? NO_RESUME_MESSAGE : problem instanceof Error ? problem.message : '请重试。', true);
    } finally {
      setWorking(current => current.filter(id => id !== radarJob.id));
    }
  }
  return { working, errors, collect };
}
