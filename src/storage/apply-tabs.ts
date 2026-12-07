import { browser } from 'wxt/browser';

const KEY = 'applyTabs';
export async function readApplyTabs(): Promise<Record<string, number>> {
  const stored = await browser.storage.session.get(KEY);
  const value = stored[KEY];
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, id]) => typeof id === 'number')) : {};
}
export async function rememberApplyTab(packId: string, tabId: number): Promise<void> {
  await browser.storage.session.set({ [KEY]: { ...await readApplyTabs(), [packId]: tabId } });
}
export function watchApplyTabs(callback: (tabs: Record<string, number>) => void): () => void {
  let active = true;
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'session' && KEY in changes) void readApplyTabs().then(tabs => { if (active) callback(tabs); }).catch(() => {});
  };
  browser.storage.onChanged.addListener(listener);
  return () => { active = false; browser.storage.onChanged.removeListener(listener); };
}
