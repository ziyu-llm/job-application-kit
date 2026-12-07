import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { readApplyTabs, rememberApplyTab, watchApplyTabs } from './apply-tabs';
beforeEach(() => fakeBrowser.reset());
it('投递标签页存在 session，重新读取保留多家公司；订阅可取消', async () => {
  expect(await readApplyTabs()).toEqual({});
  const callback = vi.fn(); const stop = watchApplyTabs(callback);
  await rememberApplyTab('a', 42); await Promise.resolve();
  await rememberApplyTab('b', 93); await Promise.resolve();
  expect(await readApplyTabs()).toEqual({ a: 42, b: 93 });
  expect(callback).toHaveBeenLastCalledWith({ a: 42, b: 93 });
  expect((await browser.storage.local.get('applyTabs')).applyTabs).toBeUndefined();
  stop(); callback.mockClear(); await rememberApplyTab('a', 94); await Promise.resolve();
  expect(callback).not.toHaveBeenCalled();
});
