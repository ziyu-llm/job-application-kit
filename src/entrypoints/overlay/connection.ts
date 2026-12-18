import { browser } from 'wxt/browser';
import { shownFrames } from './shown-frames';
import { isExtensionMessage, type JobPageRead, type PageMessage, type PanelRequest, type FocusedField } from '../../contracts';

export interface FocusedTarget { field: FocusedField; tabId: number; frameId: number }
export type FillResult = { type: 'FILL_RESULT'; ok: boolean; error?: string };
export interface PanelConnection {
  request(message: Extract<PanelRequest, { type: 'GET_SELECTION' | 'GET_PAGE_LANG' }>): Promise<unknown>;
  subscribeFocused(callback: (target: FocusedTarget | null) => void): () => void;
  fill(tabId: number, frameId: number, fieldToken: string, value: string): Promise<FillResult>;
  /** v0.3 自动填写：这个标签页里有哪些 frame（网申表常在 iframe 里）。顺便给还没有脚本的网页补上 */
  frames(tabId: number): Promise<number[]>;
  /** v0.3 自动填写：问某一个 frame。网页没回话就返回 null */
  ask(tabId: number, frameId: number, message: Extract<PanelRequest, { type: 'SCAN_FORM' | 'AUTOFILL_FIELD' | 'ANSWER_FIELD' | 'ADD_ENTRY' | 'KEEP_ENTRY' | 'UPLOAD_FILE' }>): Promise<PageMessage | null>;
  /** v0.3 一键收岗位：取某一个 frame 里的岗位描述。网页没回话就返回 null */
  readJob(tabId: number, frameId: number): Promise<JobPageRead | null>;
  /** 标签页切换、导航、当前页主动发 PAGE_LANG 时，重新读取当前网页语言。 */
  subscribe(onPageChange: () => void): () => void;
}
/** 插件重新加载以后，旧浮窗里 browser.* 一调就同步抛错（Extension context invalidated），会记进插件的 Errors 页 */
export function safely(call: () => Promise<unknown>): void { try { void call().catch(() => {}); } catch { /* 插件已经重新加载，这个浮窗马上会被收掉 */ } }
/** 网页打开多久还没加载完，就不再等（毫秒） */
const SETTLE_FOR = 3_000;
const injecting = new Map<number, Promise<unknown>>();
/**
 * 把读网页的脚本放进已经开着的网页。Chrome 只给「装好或重新加载插件之后」打开的网页自动放脚本，
 * 在那之前就开着的网页里没有，不补的话用户得一个个刷新。
 * 同一个标签页同时只放一次；已经有脚本的网页再放一次也没事（WXT 会让旧的那份停下）。
 */
function injectPageScript(tabId: number): Promise<unknown> {
  const pending = injecting.get(tabId) ?? browser.scripting.executeScript({
    target: { tabId, allFrames: true }, files: ['/content-scripts/content.js'], injectImmediately: true,
  }).finally(() => injecting.delete(tabId));
  injecting.set(tabId, pending);
  return pending;
}
export const pageConnection: PanelConnection = {
  async request(message) {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null) throw new Error('找不到当前标签页，请打开招聘网页后重试。');
    let response: unknown;
    const tabId = tab.id;
    const ask = () => browser.tabs.sendMessage(tabId, message, { frameId: 0 });
    try { response = await ask(); }
    catch (problem) {
      try {
        // 还在加载的网页，Chrome 稍后会自己放脚本；浮窗过一会儿会再问
        if (tab.status === 'loading' && message.type === 'GET_PAGE_LANG') throw problem;
        await injectPageScript(tabId);
        response = await ask();
      } catch { throw new Error('无法读取当前网页。Chrome 自带页面和应用商店不支持读取，其他网页请刷新后重试。'); }
    }
    if (!isExtensionMessage(response)) throw new Error('网页返回的消息格式不正确，请刷新后重试。');
    return response;
  },
  async frames(tabId) {
    const target = { tabId, allFrames: true };
    const look = () => browser.scripting.executeScript({ target, injectImmediately: true, func: () => ({ ready: document.readyState === 'complete', age: performance.now() }) }).catch(() => []);
    let found = await look();
    // 刚打开的网页等它加载完，但最多等到打开后 3 秒：有的网页一个脚本下不来，内容早就出来了却一直算没加载完
    const top = found.find(frame => frame.frameId === 0)?.result;
    if (top && !top.ready && top.age < SETTLE_FOR) {
      await Promise.race([browser.scripting.executeScript({ target, func: () => true }).catch(() => []), new Promise(done => setTimeout(done, SETTLE_FOR - top.age))]);
      found = await look();
    }
    if (!found.length) throw new Error('无法读取当前网页，请刷新后重试。');
    const answer = await browser.tabs.sendMessage(tabId, { type: 'GET_PAGE_LANG' }, { frameId: 0 }).catch(() => null);
    if (!answer) await injectPageScript(tabId).catch(() => {});
    const run: Parameters<typeof shownFrames>[0] = (func, args) => browser.scripting.executeScript({ target, injectImmediately: true, func, args }).then((all) => all.map((r) => ({ frameId: r.frameId, result: r.result as never })), () => []);
    return shownFrames(run, found.map((f) => f.frameId).sort((a, b) => a - b));
  },
  async ask(tabId, frameId, message) {
    const answer: unknown = await browser.tabs.sendMessage(tabId, message, { frameId }).catch(() => null);
    return isExtensionMessage(answer) ? (answer as PageMessage) : null;
  },
  async readJob(tabId, frameId) {
    const answer: unknown = await browser.tabs.sendMessage(tabId, { type: 'GET_JOB_PAGE' } satisfies PanelRequest, { frameId }).catch(() => null);
    return isExtensionMessage(answer) && answer.type === 'JOB_PAGE' ? answer : null;
  },
  async fill(tabId, frameId, fieldToken, value) {
    const failure: FillResult = { type: 'FILL_RESULT', ok: false, error: '无法填入当前网页，请重新点中输入框，或复制后手动粘贴。' };
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id !== tabId) return failure;
      const response: unknown = await browser.tabs.sendMessage(tabId, { type: 'FILL_FIELD', fieldToken, value }, { frameId });
      if (!isExtensionMessage(response) || response.type !== 'FILL_RESULT') return failure;
      return response.ok ? { type: 'FILL_RESULT', ok: true } : { ...failure, error: typeof response.error === 'string' && response.error ? response.error : failure.error };
    } catch { return failure; }
  },
  subscribeFocused(callback) {
    let active = true; let generation = 0; let order = 0; let accepted = 0; let focusedTab: number | undefined;
    const revisions = new Map<number, number>();
    const clear = () => { ++generation; focusedTab = undefined; if (active) callback(null); };
    const updated = (_id: number, info: { status?: string; url?: string }) => {
      if (info.status !== 'loading' && info.url === undefined) return;
      revisions.set(_id, (revisions.get(_id) ?? 0) + 1);
      if (_id === focusedTab) clear();
    };
    const message = (value: unknown, sender: { tab?: { id?: number }; frameId?: number }) => {
      if (!isExtensionMessage(value) || value.type !== 'FIELD_FOCUSED' || sender.tab?.id == null || sender.frameId == null) return;
      const tabId = sender.tab.id; const frameId = sender.frameId; const epoch = generation; const revision = revisions.get(tabId) ?? 0; const request = ++order;
      void browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
        if (active && epoch === generation && revision === (revisions.get(tabId) ?? 0) && request > accepted && tab?.id === tabId) { accepted = request; focusedTab = tabId; callback({ field: value, tabId, frameId }); }
      }).catch(() => {});
    };
    browser.tabs.onActivated.addListener(clear); browser.tabs.onUpdated.addListener(updated); browser.runtime.onMessage.addListener(message);
    return () => { active = false; ++generation; browser.tabs.onActivated.removeListener(clear); browser.tabs.onUpdated.removeListener(updated); browser.runtime.onMessage.removeListener(message); };
  },
  subscribe(onPageChange) {
    let active = true;
    const activated = () => onPageChange();
    const updated = (_id: number, info: { status?: string; url?: string }, tab: { active?: boolean }) => {
      if (tab.active && (info.status === 'complete' || info.url !== undefined)) onPageChange();
    };
    const message = (value: unknown, sender: { tab?: { id?: number } }) => {
      if (!isExtensionMessage(value) || value.type !== 'PAGE_LANG' || sender.tab?.id == null) return;
      const senderId = sender.tab.id;
      void browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
        if (active && tab?.id === senderId) onPageChange();
      }).catch(() => {});
    };
    browser.tabs.onActivated.addListener(activated);
    browser.tabs.onUpdated.addListener(updated);
    browser.runtime.onMessage.addListener(message);
    return () => {
      active = false;
      browser.tabs.onActivated.removeListener(activated);
      browser.tabs.onUpdated.removeListener(updated);
      browser.runtime.onMessage.removeListener(message);
    };
  },
};
