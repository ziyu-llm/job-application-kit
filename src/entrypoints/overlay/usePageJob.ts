// 这一页是哪个岗位、收过没有、匹配度生成到哪了
import { useEffect, useState } from 'react';
import { isMatchV2, sourceId, textLang, type Job, type JobPageRead } from '../../contracts';
import { addJob } from '../../storage';
import { collectedOn } from '../../storage/jobs';
import { readMatchRuns, watchMatchRuns, type MatchProblem } from '../../storage/match-run';
import type { PanelConnection } from '../sidepanel/connection';
import type { Page } from './usePage';
import { useRuns } from './useRuns';

/** 网页刚打开时隔多久再读一次（毫秒）：很多招聘网站先给空壳，过几秒才放内容 */
const EARLY = [400, 800, 1_200, 1_600]; const LATER = 2_000;
/** 一直没有文字，等这么久就不等了 */
const BLANK_FOR = 8_000;
/** 选中这么多字，才当成要收的岗位描述 */
export const ENOUGH = 50;

type Reads = Pick<PanelConnection, 'frames' | 'readJob'>;
/** 岗位描述常常在嵌进来的框架里。几个框架都有就说不准是哪个，以最外层的为准 */
export async function readPage(connection: Reads, tabId: number): Promise<JobPageRead | null> {
  const frames = await connection.frames(tabId).catch(() => []);
  const all = (await Promise.all(frames.map(async id => ({ id, read: await connection.readJob(tabId, id) })))).filter((one): one is { id: number; read: JobPageRead } => !!one.read);
  const top = all.find(one => one.id === 0)?.read;
  const found = all.filter(one => one.read.jd);
  const main = top?.jd ? top : found.length === 1 ? found[0]!.read : top ?? null;
  return main && { ...main, selection: all.map(one => one.read.selection).sort((a, b) => b.length - a.length)[0]!, jobLike: main.jobLike || found.length > 0, blank: all.every(one => one.read.blank) };
}

/** 取不准时，用户选中的那段 */
export const pickedOn = (read: JobPageRead | null): string | null => read && !read.jd && read.selection.length >= ENOUGH ? read.selection : null;

export interface PageJob { read: JobPageRead | null; /** 看过一遍了 */ checked: boolean }
/** 浮窗开着时一直看这一页。有的网站点另一个岗位时网址不变，不能只在换网址时读 */
export function usePageJob(connection: Reads, tabId: number, url: string | undefined): PageJob {
  const [state, setState] = useState<PageJob>({ read: null, checked: false });
  useEffect(() => {
    setState({ read: null, checked: false });
    if (url === undefined) return;
    let active = true; let timer: ReturnType<typeof setTimeout>; let turn = 0; const from = Date.now();
    const look = async () => {
      if (!document.hidden) {
        const read = await readPage(connection, tabId);
        if (!active) return;
        const next = { read, checked: !read?.blank || Date.now() - from > BLANK_FOR };
        setState(old => JSON.stringify(old) === JSON.stringify(next) ? old : next);
      }
      if (active) timer = setTimeout(() => void look(), EARLY[turn++] ?? LATER);
    };
    void look();
    return () => { active = false; clearTimeout(timer); };
  }, [connection, tabId, url]);
  return state;
}

/** 收下这一页的岗位，接着在后台生成匹配度。点的时候重新读一遍：网页可能刚换了岗位 */
/** given：网页上没有岗位描述时，用户粘贴的那段 */
export async function collectPage(connection: Reads, tabId: number, page: Page, given?: string): Promise<Job> {
  const [read, tab] = await Promise.all([readPage(connection, tabId), browser.tabs.get(tabId).catch(() => null)]);
  const text = given?.trim() || (read?.jd ?? pickedOn(read));
  if (!text) throw new Error('未能读取岗位描述，请在网页上选中后重试。');
  const id = crypto.randomUUID(); const lang = textLang(text); const url = tab?.url ?? page.url;
  const draft: Job = {
    id, company: read?.company ?? '', role: read?.role ?? '', lang, jd: { id: sourceId.jd(id), kind: 'jd', lang, text, url },
    interviewNotes: [], stage: 'collected', createdAt: new Date().toISOString(),
  };
  return await addJob(draft, all => collectedOn(all, { url, jd: text })) ?? draft;
}

export interface MatchState { working: boolean; problem?: MatchProblem; run: (jobId: string) => void }
/** 这个岗位的匹配度在后台生成到哪了 */
export function useMatch(job: Job | undefined): MatchState {
  const runs = useRuns(readMatchRuns, watchMatchRuns);
  const { working, problem } = runs.of(job?.id ?? ''); const done = isMatchV2(job?.match);
  return { working: !done && working, problem: done ? undefined : problem, run: jobId => runs.ask(jobId, { type: 'MATCH_RUN', jobId }) };
}
