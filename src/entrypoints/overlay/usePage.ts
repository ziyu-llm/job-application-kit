import { useEffect, useState } from 'react';
import { isApplyPageUrl, isExtensionMessage, type Job, type Lang, type PanelRequest } from '../../contracts';
import { readApplyTabs, watchApplyTabs } from '../../storage/apply-tabs';

export interface Page { url: string; title: string; lang: Lang }
/** 浮窗所在的那一页。只认自己这个标签页，不问「当前标签页」：几个标签页同时开着时不会串 */
export function usePage(tabId: number): { page: Page | null; reread: () => void } {
  const [page, setPage] = useState<Page | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let active = true; let order = 0;
    const read = async () => {
      const mine = ++order;
      const [tab, answer] = await Promise.all([
        browser.tabs.get(tabId).catch(() => null),
        browser.tabs.sendMessage(tabId, { type: 'GET_PAGE_LANG' } satisfies PanelRequest, { frameId: 0 }).catch(() => null) as Promise<unknown>,
      ]);
      if (!active || mine !== order) return;
      const lang = isExtensionMessage(answer) && answer.type === 'PAGE_LANG' ? answer.lang.lang : null;
      setPage(old => {
        const next = { url: tab?.url ?? old?.url ?? '', title: tab?.title ?? old?.title ?? '', lang: lang ?? old?.lang ?? 'zh' };
        return old && JSON.stringify(old) === JSON.stringify(next) ? old : next;
      });
    };
    const updated = (id: number, info: { status?: string; url?: string; title?: string }) => { if (id === tabId && (info.url !== undefined || info.title !== undefined || info.status === 'complete')) void read(); };
    const heard = (message: unknown, sender: { tab?: { id?: number }; frameId?: number }) => { if (sender.tab?.id === tabId && sender.frameId === 0 && isExtensionMessage(message) && message.type === 'PAGE_LANG') void read(); };
    browser.tabs.onUpdated.addListener(updated); browser.runtime.onMessage.addListener(heard);
    void read();
    return () => { active = false; browser.tabs.onUpdated.removeListener(updated); browser.runtime.onMessage.removeListener(heard); };
  }, [tabId, turn]);
  return { page, reread: () => setTurn(now => now + 1) };
}

/** 这一页是哪个岗位的投递页。先看网址（几个都对得上时取最具体的），再看是不是从这个岗位点「打开投递页」开的 */
export function jobOnPage(jobs: readonly Job[], page: { url: string }, tabId: number, tabs: Record<string, number>): Job | undefined {
  const length = (job: Job) => (job.applyUrl ?? job.jd.url ?? '').length;
  return jobs.filter(job => isApplyPageUrl(page.url, job)).sort((a, b) => length(b) - length(a))[0] ?? jobs.findLast(job => tabs[job.id] === tabId);
}
export function useApplyTabs(): Record<string, number> | undefined {
  const [tabs, setTabs] = useState<Record<string, number>>();
  useEffect(() => {
    let active = true;
    const stop = watchApplyTabs(next => { if (active) setTabs(next); });
    void readApplyTabs().catch(() => ({})).then(next => { if (active) setTabs(now => now ?? next); });
    return () => { active = false; stop(); };
  }, []);
  return tabs;
}
