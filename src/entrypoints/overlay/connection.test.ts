import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { pageConnection } from './connection';

beforeEach(() => fakeBrowser.reset());
afterEach(() => vi.restoreAllMocks());
describe('网页消息适配层', () => {
  it('向当前窗口活动标签页发请求，并验证返回消息', async () => {
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42 }]);
    const response = { type: 'PAGE_LANG', url: 'https://example.com/', lang: { lang: 'en', confidence: 'high' } };
    const send = vi.spyOn(browser.tabs, 'sendMessage').mockImplementation(async () => response);
    expect(await pageConnection.request({ type: 'GET_PAGE_LANG' })).toEqual(response);
    expect(send).toHaveBeenCalledWith(42, { type: 'GET_PAGE_LANG' }, { frameId: 0 });
    send.mockImplementationOnce(async () => ({ type: 'PAGE_LANG', lang: 'bad' }));
    await expect(pageConnection.request({ type: 'GET_PAGE_LANG' })).rejects.toThrow('消息格式不正确');
  });
  it('没有活动标签页和 content script 不可达时给出可读错误', async () => {
    const query = vi.spyOn(browser.tabs, 'query').mockImplementation(async () => []);
    await expect(pageConnection.request({ type: 'GET_SELECTION' })).rejects.toThrow('找不到当前标签页');
    query.mockImplementation(async () => [{ id: 42 }]);
    vi.spyOn(browser.tabs, 'sendMessage').mockImplementation(async () => { throw new Error('No receiver'); });
    const inject = vi.fn(async () => { throw new Error('Cannot access a chrome:// URL'); });
    vi.spyOn(browser, 'scripting', 'get').mockReturnValue({ executeScript: inject } as never);
    await expect(pageConnection.request({ type: 'GET_SELECTION' })).rejects.toThrow('无法读取当前网页');
    expect(inject).toHaveBeenCalledOnce();
  });
  it('插件装好或重新加载之前就开着的网页：自己补放读取脚本，不用刷新网页', async () => {
    const response = { type: 'PAGE_LANG', url: 'https://example.com/', lang: { lang: 'en', confidence: 'high' }, jobLike: true };
    let injected = false;
    const inject = vi.fn(async () => { injected = true; return []; });
    vi.spyOn(browser, 'scripting', 'get').mockReturnValue({ executeScript: inject } as never);
    const query = vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, status: 'loading' }]);
    vi.spyOn(browser.tabs, 'sendMessage').mockImplementation(async () => { if (!injected) throw new Error('No receiver'); return response; });
    // 还在加载的网页等 Chrome 自己放
    await expect(pageConnection.request({ type: 'GET_PAGE_LANG' })).rejects.toThrow();
    expect(inject).not.toHaveBeenCalled();
    query.mockImplementation(async () => [{ id: 42, status: 'complete' }]);
    // 同时问两次只放一次
    expect(await Promise.all([pageConnection.request({ type: 'GET_PAGE_LANG' }), pageConnection.request({ type: 'GET_PAGE_LANG' })])).toEqual([response, response]);
    expect(inject).toHaveBeenCalledOnce();
    expect(inject).toHaveBeenCalledWith({ target: { tabId: 42, allFrames: true }, files: ['/content-scripts/content.js'], injectImmediately: true });
  });
  it('网页有脚本一直下不来：等到打开后 3 秒就直接读，不一直等', async () => {
    vi.useFakeTimers();
    try {
      let age = 1_000;
      const execute = vi.fn((ask: { injectImmediately?: boolean }) => ask.injectImmediately ? Promise.resolve([{ frameId: 0, result: { ready: false, age } }]) : new Promise(() => {}));
      vi.spyOn(browser, 'scripting', 'get').mockReturnValue({ executeScript: execute } as never);
      vi.spyOn(browser.tabs, 'sendMessage').mockImplementation(async () => ({ type: 'PAGE_LANG' }));
      const frames = vi.fn(); void pageConnection.frames(42).then(frames);
      await vi.advanceTimersByTimeAsync(1_900); expect(frames).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200); expect(frames).toHaveBeenCalledWith([0]);
      // 已经开了很久的，马上就读
      age = 9_000; expect(await pageConnection.frames(42)).toEqual([0]);
    } finally { vi.useRealTimers(); }
  });
  it('订阅与卸载三个浏览器监听器', () => {
    const onActivated = vi.spyOn(browser.tabs.onActivated, 'addListener');
    const onUpdated = vi.spyOn(browser.tabs.onUpdated, 'addListener');
    const onMessage = vi.spyOn(browser.runtime.onMessage, 'addListener');
    const removeActivated = vi.spyOn(browser.tabs.onActivated, 'removeListener');
    const removeUpdated = vi.spyOn(browser.tabs.onUpdated, 'removeListener');
    const removeMessage = vi.spyOn(browser.runtime.onMessage, 'removeListener');
    const callback = vi.fn(); const unsubscribe = pageConnection.subscribe(callback);
    expect(onActivated).toHaveBeenCalledOnce(); expect(onUpdated).toHaveBeenCalledOnce(); expect(onMessage).toHaveBeenCalledOnce();
    unsubscribe();
    expect(removeActivated).toHaveBeenCalledWith(onActivated.mock.calls[0]![0]);
    expect(removeUpdated).toHaveBeenCalledWith(onUpdated.mock.calls[0]![0]);
    expect(removeMessage).toHaveBeenCalledWith(onMessage.mock.calls[0]![0]);
  });
});

const focusedMessage = { type: 'FIELD_FOCUSED', fieldToken: 'token-1', url: 'https://example.com/', label: '学校', placeholder: '', name: 'school', tag: 'input', inputType: 'text', maxLength: null, options: null };
it('GET_SELECTION 只问顶层，填入精确指定 tab/frame/token，失败统一返回可读错误', async () => {
  vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42 }]);
  const send = vi.spyOn(browser.tabs, 'sendMessage').mockImplementation(async () => ({ type: 'SELECTION_CAPTURED', text: '岗位', url: 'https://example.com', pageTitle: '岗位', lang: { lang: 'zh', confidence: 'high' } }));
  await pageConnection.request({ type: 'GET_SELECTION' });
  expect(send).toHaveBeenLastCalledWith(42, { type: 'GET_SELECTION' }, { frameId: 0 });
  send.mockImplementationOnce(async () => ({ type: 'FILL_RESULT', ok: true }));
  expect(await pageConnection.fill(42, 7, 'one-time', '学校')).toEqual({ type: 'FILL_RESULT', ok: true });
  expect(send).toHaveBeenLastCalledWith(42, { type: 'FILL_FIELD', fieldToken: 'one-time', value: '学校' }, { frameId: 7 });
  send.mockImplementationOnce(async () => ({ type: 'FILL_RESULT', ok: false, error: '这个框已经失效' }));
  expect(await pageConnection.fill(42, 7, 'one-time', '学校')).toMatchObject({ ok: false, error: '这个框已经失效' });
  send.mockImplementationOnce(async () => undefined);
  expect(await pageConnection.fill(42, 7, 'one-time', '学校')).toMatchObject({ ok: false });
  send.mockRejectedValueOnce(new Error('No receiver'));
  expect(await pageConnection.fill(42, 7, 'one-time', '学校')).toMatchObject({ ok: false });
  send.mockClear();
  expect(await pageConnection.fill(99, 7, 'one-time', '学校')).toMatchObject({ ok: false });
  expect(send).not.toHaveBeenCalled();
});
it('只接收当前窗口活动标签页的 FIELD_FOCUSED，切页/导航清空并卸载监听', async () => {
  vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42 }]);
  const add = vi.spyOn(browser.runtime.onMessage, 'addListener');
  const activated = vi.spyOn(browser.tabs.onActivated, 'addListener');
  const updated = vi.spyOn(browser.tabs.onUpdated, 'addListener');
  const remove = vi.spyOn(browser.runtime.onMessage, 'removeListener');
  const callback = vi.fn(); const stop = pageConnection.subscribeFocused(callback);
  const deliver = add.mock.calls[0]![0] as unknown as (value: unknown, sender: unknown) => void;
  deliver(focusedMessage, { tab: { id: 99 }, frameId: 0 }); await Promise.resolve();
  deliver({ ...focusedMessage, fieldToken: 123 }, { tab: { id: 42 }, frameId: 2 }); await Promise.resolve();
  expect(callback).not.toHaveBeenCalled();
  deliver(focusedMessage, { tab: { id: 42 }, frameId: 7 }); await Promise.resolve();
  expect(callback).toHaveBeenLastCalledWith({ field: focusedMessage, tabId: 42, frameId: 7 });
  const change = updated.mock.calls[0]![0] as unknown as (id: number, info: unknown) => void;
  change(99, { status: 'loading' }); expect(callback).toHaveBeenCalledTimes(1);
  change(42, { url: 'https://example.com/next' }); expect(callback).toHaveBeenLastCalledWith(null);
  const activate = activated.mock.calls[0]![0] as unknown as () => void;
  activate(); expect(callback).toHaveBeenLastCalledWith(null);
  stop(); expect(remove).toHaveBeenCalledWith(add.mock.calls[0]![0]);
  callback.mockClear(); deliver(focusedMessage, { tab: { id: 42 }, frameId: 7 }); await Promise.resolve();
  expect(callback).not.toHaveBeenCalled();
});

it('活动标签页 URL 改变时通知首页更新，不必等整页重新加载', () => {
  const add = vi.spyOn(browser.tabs.onUpdated, 'addListener');
  const callback = vi.fn(); const stop = pageConnection.subscribe(callback);
  const changed = add.mock.calls[0]![0] as unknown as (id: number, info: { url?: string }, tab: { active: boolean }) => void;
  changed(42, { url: 'https://example.com/apply' }, { active: true }); expect(callback).toHaveBeenCalledOnce();
  changed(99, { url: 'https://example.com/elsewhere' }, { active: false }); expect(callback).toHaveBeenCalledOnce();
  stop();
});
