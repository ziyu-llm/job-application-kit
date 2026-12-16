// 浮窗后台：开关、一次性口令、重新出现。网页那一头用假的代替，真的在 scripts/try-overlay.mjs 里试
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (...args: never[]) => unknown;
const api = vi.hoisted(() => ({ browser: {} as Record<string, unknown> }));
vi.mock('wxt/browser', () => api);
vi.mock('../storage', () => ({ readTheme: async () => 'light' }));

let session: Record<string, unknown>; let shown: Set<number>; let urls: string[]; let opened: string[]; let refuse: boolean;
let on: { removed: Listener; updated: Listener; message: Listener };

beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers();
  session = {}; shown = new Set(); urls = []; opened = []; refuse = false;
  const hear = (name: keyof typeof on) => ({ addListener: (listener: Listener) => { on[name] = listener; } });
  on = {} as typeof on;
  Object.assign(api.browser, {
    runtime: { getURL: (path: string) => `chrome-extension://me${path}`, onMessage: hear('message') },
    storage: { session: {
      get: async (key: string | null) => key === null ? { ...session } : { [key]: session[key] },
      set: async (next: Record<string, unknown>) => { Object.assign(session, next); },
      remove: async (key: string) => { delete session[key]; },
    } },
    tabs: { create: async ({ url }: { url: string }) => { opened.push(url); }, onRemoved: hear('removed'), onUpdated: hear('updated') },
    scripting: { executeScript: async ({ target, files, args, func }: { target: { tabId: number }; files?: string[]; args?: string[]; func?: Listener }) => {
      if (refuse) throw new Error('不让放');
      if (files) return [];
      if (args) { urls.push(args[0]!); shown.add(target.tabId); return []; }
      if (String(func).includes('destroy')) { shown.delete(target.tabId); return []; }
      return [{ result: shown.has(target.tabId) }];
    } },
  });
  (await import('./background')).startOverlay();
});
afterEach(() => vi.useRealTimers());

const toggle = async (id = 1, url = 'https://example.com') => (await import('./background')).toggleOverlay({ id, url });
const token = () => urls.at(-1)!.split('#')[1]!.split('.')[0]!;
const ask = (message: unknown, tabId: number) => new Promise(answer => { if (on.message(...[message, { tab: { id: tabId }, frameId: 3 }, answer] as never[]) !== true) answer(undefined); });
const hello = (text: string, tabId = 1) => ask({ type: 'OVERLAY_HELLO', token: text }, tabId);
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('开关', () => {
  it('点一下开，再点一下关；连点不会开出两个', async () => {
    await toggle(); expect(shown).toEqual(new Set([1])); await hello(token());
    await toggle(); expect(shown.size).toBe(0); expect(session).toEqual({});
    await Promise.all([toggle(), toggle(), toggle()]);
    expect(shown).toEqual(new Set([1])); expect(urls).toHaveLength(2);
  });
  it('网页不让放：打开主页面，不记成开着；已经在主页面上什么都不做', async () => {
    refuse = true; await toggle();
    expect(opened).toEqual(['chrome-extension://me/manager.html']); expect(session).toEqual({});
    await toggle(2, 'chrome-extension://me/manager.html#jobs'); expect(opened).toHaveLength(1);
  });
  it('放进去了却没来核对口令（例如 COEP）：收掉，打开主页面；等的时候又点一下也一样', async () => {
    await toggle(); await toggle(); await vi.advanceTimersByTimeAsync(3100);
    expect(shown.size).toBe(0); expect(opened).toHaveLength(1); expect(session).toEqual({});
  });
});

describe('口令', () => {
  it('同一个标签页、第一次用才认', async () => {
    await toggle(); const right = token();
    expect(await hello('guess')).toEqual({ ok: false });
    expect(await hello(right, 2)).toEqual({ ok: false });
    expect(await hello(right)).toEqual({ ok: true, tabId: 1 });
    expect(await hello(right)).toEqual({ ok: false });
    await vi.advanceTimersByTimeAsync(3100); expect(shown.size).toBe(1); expect(opened).toEqual([]);
  });
});

describe('重新出现', () => {
  it('网页刷新、跳转后在原来的位置放回去，换一个新口令；别的标签页不出现', async () => {
    await toggle(); const first = token(); await hello(first);
    void ask({ type: 'OVERLAY_POS', pos: { x: 40, y: 60 } }, 1); await settle();
    shown.clear();
    on.updated(...[1, { status: 'complete' }] as never[]); on.updated(...[2, { status: 'complete' }] as never[]); await settle();
    expect(shown).toEqual(new Set([1])); expect(token()).not.toBe(first);
    expect(session).toMatchObject({ 'overlay:1': { pos: { x: 40, y: 60 } } });
  });
  it('跳到放不了的网页：不打开主页面，跳回来还在', async () => {
    await toggle(); await hello(token()); shown.clear(); refuse = true;
    on.updated(...[1, { status: 'complete' }] as never[]); await settle();
    expect(opened).toEqual([]);
    refuse = false; on.updated(...[1, { status: 'complete' }] as never[]); await settle(); expect(shown.size).toBe(1);
  });
  it('点了 ×、关了标签页，就不再出现；后退恢复出来的旧浮窗收掉', async () => {
    await toggle(); await hello(token()); void ask({ type: 'OVERLAY_CLOSE' }, 1); await settle();
    expect(shown.size).toBe(0);
    shown.add(1); void ask({ type: 'OVERLAY_CHECK' }, 1); await settle(); expect(shown.size).toBe(0);
    await toggle(); on.removed(...[1] as never[]); await settle(); expect(session).toEqual({});
  });
});
