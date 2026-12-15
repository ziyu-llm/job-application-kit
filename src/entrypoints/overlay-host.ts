import { createHost, type OverlayHost } from '../overlay/host';

/** 后台每次打开浮窗时放进网页。已经有一份就换成新的，补了几次的记录接着算 */
export default defineUnlistedScript(() => {
  const world = globalThis as { __intoaiOverlay?: OverlayHost };
  const old = world.__intoaiOverlay;
  old?.destroy();
  world.__intoaiOverlay = createHost({
    alive: () => { try { return !!browser.runtime?.id; } catch { return false; } },
    send: message => { try { void browser.runtime.sendMessage(message).catch(() => {}); } catch { /* 插件已经重新加载 */ } },
    listen: callback => {
      const listener = (message: unknown) => { callback(message); };
      browser.runtime.onMessage.addListener(listener);
      return () => { try { browser.runtime.onMessage.removeListener(listener); } catch { /* 同上 */ } };
    },
  }, old?.repairs);
});
