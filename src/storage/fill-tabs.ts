// 每个标签页的网申填到哪一步、在哪一页见过网申表。浮窗一刷新就重新加载，自己记不住。
// 放在 session 里：关掉浏览器就没了，网页也读不到
import { browser } from 'wxt/browser';

interface Slot<T> { read(): Promise<T | null>; write(value: T): Promise<void> }
const slot = <T>(key: string): Slot<T> => ({
  read: async () => ((await browser.storage.session.get(key))[key] as T | undefined) ?? null,
  write: value => browser.storage.session.set({ [key]: value }),
});
export const fillSlot = <T>(tabId: number) => slot<T>(`fill:${tabId}`);
export const seenFormSlot = (tabId: number) => slot<string>(`seenForm:${tabId}`);
export async function forgetFillTab(tabId: number): Promise<void> {
  await browser.storage.session.remove(`fill:${tabId}`); await browser.storage.session.remove(`seenForm:${tabId}`);
}
