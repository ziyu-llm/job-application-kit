import { createFieldController, trackFields } from '../page/fields';
import { handleMessage } from '../page/messages';

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: true,
  runAt: 'document_idle',
  main(ctx) {
    const fields = createFieldController(document);
    const stopTracking = trackFields(document, fields, message => browser.runtime.sendMessage(message));
    const listener: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (msg, _sender, sendResponse) => {
      const response = handleMessage(msg, document, window, fields);
      if (response !== null) sendResponse(response);
    };
    browser.runtime.onMessage.addListener(listener);
    ctx.onInvalidated(() => {
      stopTracking();
      browser.runtime.onMessage.removeListener(listener);
    });

    const language = handleMessage({ type: 'GET_PAGE_LANG' }, document, window);
    if (language !== null) {
      // No receiver is expected when the side panel is closed.
      void browser.runtime.sendMessage(language).catch(() => {});
    }
  },
});
