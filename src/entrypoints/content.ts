import { createFieldController, trackFields } from '../page/fields';
import { handleMessage } from '../page/messages';

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: true,
  runAt: 'document_idle',
  main(ctx) {
    const fields = createFieldController(document);
    // 脚本停下有两种情况：插件重新加载了（browser.runtime 已经被 Chrome 拿走），或者同一个插件又放了一份新的进来。
    // 所以停下时不能再碰 browser.runtime：各个回调自己看 ctx.isInvalid，停了就不做事。
    const stopTracking = trackFields(document, fields, message => ctx.isInvalid ? undefined : browser.runtime.sendMessage(message));
    ctx.onInvalidated(stopTracking);
    const listener: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (msg, _sender, sendResponse) => {
      if (ctx.isInvalid) return;
      const response = handleMessage(msg, document, window, fields);
      if (response !== null) sendResponse(response);
    };
    browser.runtime.onMessage.addListener(listener);

    const language = handleMessage({ type: 'GET_PAGE_LANG' }, document, window);
    if (language !== null) {
      // No receiver is expected when the side panel is closed.
      void browser.runtime.sendMessage(language).catch(() => {});
    }
  },
});
