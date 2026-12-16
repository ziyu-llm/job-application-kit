// 浮窗的后台部分：点图标开关，发一次性口令，网页刷新、跳转后在同一个标签页里放回去
import { browser } from 'wxt/browser';
import { isOverlayMessage, type OverlayHello, type OverlayPos, type Theme } from '../contracts';
import { readTheme } from '../storage';
import { forgetFillTab } from '../storage/fill-tabs';
import type { OverlayHost } from './host';

/** 开着浮窗的标签页。放在 session 里：后台随时会被 Chrome 停掉，再起来要记得；关掉浏览器就没了。token 用过一次就清掉 */
interface OpenTab { token: string | null; pos: OverlayPos }
const PREFIX = 'overlay:';
/** 放进去以后多久没来核对口令，就当这个网页放不了 */
const HELLO_MS = 3000;

async function read(tabId: number): Promise<OpenTab | undefined> {
  const key = PREFIX + tabId;
  return (await browser.storage.session.get(key))[key] as OpenTab | undefined;
}
const write = (tabId: number, open: OpenTab) => browser.storage.session.set({ [PREFIX + tabId]: open });
const forget = (tabId: number) => browser.storage.session.remove(PREFIX + tabId);

/** 同一个标签页的开、关、核对一件件来，连点不会开出两个 */
const queues = new Map<number, Promise<unknown>>();
function inTurn<T>(tabId: number, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(tabId) ?? Promise.resolve()).then(work, work);
  const settled = next.catch(() => {}).finally(() => { if (queues.get(tabId) === settled) queues.delete(tabId); });
  queues.set(tabId, settled);
  return next;
}

type World = { __intoaiOverlay?: OverlayHost };
const openMain = () => browser.tabs.create({ url: browser.runtime.getURL('/manager.html') });
const remove = (tabId: number) => browser.scripting.executeScript({ target: { tabId }, injectImmediately: true, func: () => (globalThis as World).__intoaiOverlay?.destroy() }).catch(() => {});

/** byUser：用户点的图标，放不进去就打开主页面；自动放回去的放不进去就算了 */
async function mount(tabId: number, pos: OverlayPos, byUser: boolean): Promise<void> {
  const token = crypto.randomUUID();
  const theme = await readTheme();
  await write(tabId, { token, pos });
  const fail = async () => {
    await remove(tabId);
    if (byUser) { await forget(tabId); await openMain(); }
  };
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ['/overlay-host.js'], injectImmediately: true });
    await browser.scripting.executeScript({
      target: { tabId }, injectImmediately: true, args: [`${browser.runtime.getURL('/overlay.html')}#${token}.${theme}`, pos, theme] as [string, OverlayPos, Theme],
      func: (url: string, at: OverlayPos, color: Theme) => (globalThis as World).__intoaiOverlay?.open(url, at, color),
    });
  } catch { await fail(); return; }
  setTimeout(() => void inTurn(tabId, async () => { if ((await read(tabId))?.token === token) await fail(); }), HELLO_MS);
}

async function isShown(tabId: number): Promise<boolean> {
  const [found] = await browser.scripting.executeScript({ target: { tabId }, injectImmediately: true, func: () => !!(globalThis as World).__intoaiOverlay?.isOpen() }).catch(() => []);
  return !!found?.result;
}

export function toggleOverlay(tab: { id?: number; url?: string }): Promise<void> {
  const tabId = tab.id;
  // 已经在主页面上了，不用再开一个
  if (tabId === undefined || tab.url?.startsWith(browser.runtime.getURL('/manager.html'))) return Promise.resolve();
  return inTurn(tabId, async () => {
    const open = await read(tabId);
    const shown = open && await isShown(tabId);
    // 还没露出来就又点了一下：接着等。当成「关」的话，放不了浮窗的网页上会什么都不发生
    if (shown && open.token) return;
    if (shown) { await forget(tabId); await remove(tabId); } else await mount(tabId, open?.pos ?? null, true);
  });
}

/** 换回侧边栏时，把开着的都收掉 */
export async function closeAllOverlays(): Promise<void> {
  const ids = Object.keys(await browser.storage.session.get(null)).filter(key => key.startsWith(PREFIX)).map(key => Number(key.slice(PREFIX.length)));
  await Promise.all(ids.map(tabId => inTurn(tabId, async () => { await forget(tabId); await remove(tabId); })));
}

/** 网页加载完：这个标签页该有浮窗、现在却没有，就放回去。别的标签页什么都不做 */
const putBack = (tabId: number) => inTurn(tabId, async () => {
  const open = await read(tabId);
  if (open && !(await isShown(tabId))) await mount(tabId, open.pos, false);
});

export function startOverlay(): void {
  browser.tabs.onRemoved.addListener(tabId => { void forget(tabId); void forgetFillTab(tabId); });
  browser.tabs.onUpdated.addListener((tabId, info) => { if (info.status === 'complete') void putBack(tabId); });
  browser.runtime.onMessage.addListener((message: unknown, sender, reply: (answer: OverlayHello) => void) => {
    const tabId = sender.tab?.id;
    // 网页脚本在网页读完时会报一声，比「全部加载完」早，图片多的网页不用等
    if ((message as { type?: unknown } | null)?.type === 'PAGE_LANG' && sender.frameId === 0 && tabId !== undefined) { void putBack(tabId); return; }
    if (!isOverlayMessage(message) || tabId === undefined) return;
    if (message.type === 'OVERLAY_HELLO') {
      void inTurn(tabId, async () => {
        const open = await read(tabId);
        if (!open?.token || open.token !== message.token) return { ok: false } as const;
        await write(tabId, { ...open, token: null });
        return { ok: true, tabId } as const;
      }).then(reply, () => reply({ ok: false }));
      return true;
    }
    if (message.type === 'OVERLAY_CLOSE') void inTurn(tabId, async () => { await forget(tabId); await remove(tabId); });
    if (message.type === 'OVERLAY_POS') void inTurn(tabId, async () => { const open = await read(tabId); if (open) await write(tabId, { ...open, pos: message.pos }); });
    if (message.type === 'OVERLAY_LOST') void inTurn(tabId, async () => { const open = await read(tabId); if (open) await mount(tabId, open.pos, false); });
    if (message.type === 'OVERLAY_CHECK') void inTurn(tabId, async () => { const open = await read(tabId); if (open) await mount(tabId, open.pos, false); else await remove(tabId); });
  });
}
