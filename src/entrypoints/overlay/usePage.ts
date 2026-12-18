import { useEffect, useState } from 'react';
import { applyLang, applyUrlOf, isApplyPageUrl, isExtensionMessage, type Job, type Lang, type PanelRequest } from '../../contracts';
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

const originOf = (url: string) => { try { return new URL(url).origin; } catch { return ''; } };
const plain = (text: string) => text.toLowerCase().replace(/[\s\-_]+/g, '');
/** 网页标题或网址里提到了这家公司或这个岗位 */
function mentions(page: { url: string; title: string }, job: Job): boolean {
  const text = plain(`${page.title} ${page.url}`);
  return [job.company, job.role].map(plain).some(name => name.length >= 2 && text.includes(name));
}
/** Moka 的岗位编号写在 # 后面（#/job/编号/apply），前面的网址各个岗位都一样：编号不同就不是这个岗位 */
function otherRoute(pageUrl: string, job: Job): boolean {
  const parts = (url: string) => url.match(/#!?\/([^/?]+)\/([^/?]+)/);
  const here = parts(pageUrl); const there = parts(applyUrlOf(job) ?? '');
  return !!here && !!there && here[1] === there[1] && here[2] !== there[2];
}
export const langOn = (page: Page, job?: Job): Lang => job ? applyLang(job) : page.lang;
/**
 * 这一页是哪个岗位的投递页。先看网址（几个都对得上时取最具体的；一样具体的，取这个标签页是从它点「打开投递页」开的那个），再看是不是从这个岗位点「打开投递页」开的标签页。
 * 那个标签页后来可能去了别家网站：换了网站的，要网页上提到这家公司或这个岗位才算，不然会传错简历、标错岗位
 */
export function jobOnPage(jobs: readonly Job[], page: { url: string; title: string }, tabId: number, tabs: Record<string, number>): Job | undefined {
  const length = (job: Job) => (applyUrlOf(job) ?? '').length; const opened = (job: Job) => Number(tabs[job.id] === tabId);
  return jobs.filter(job => isApplyPageUrl(page.url, job) && !otherRoute(page.url, job)).sort((a, b) => length(b) - length(a) || opened(b) - opened(a))[0] ?? jobs.findLast(job => tabs[job.id] === tabId && !otherRoute(page.url, job) && (originOf(page.url) === originOf(applyUrlOf(job) ?? '') || mentions(page, job)));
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
