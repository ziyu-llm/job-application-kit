import { createFieldController, trackFields } from '../page/fields';
import { isExtensionMessage, type PageMessage } from '../contracts';
import { createAutofill } from '../page/autofill';
import { handleMessage } from '../page/messages';

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: true,
  runAt: 'document_idle',
  // 默认会用 postMessage 报一声「脚本来了」，里面有插件编号，网页听得到
  noScriptStartedPostMessage: true,
  main(ctx) {
    const autofill = createAutofill(document);
    const fields = createFieldController(document, autofill.tokenOf);
    // 脚本停下有两种情况：插件重新加载了（browser.runtime 已经被 Chrome 拿走），或者同一个插件又放了一份新的进来。
    // 所以停下时不能再碰 browser.runtime：各个回调自己看 ctx.isInvalid，停了就不做事。
    const stopTracking = trackFields(document, fields, message => ctx.isInvalid || autofill.isBusy() ? undefined : browser.runtime.sendMessage(message));
    ctx.onInvalidated(stopTracking);
    const listener: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (msg, _sender, sendResponse) => {
      if (ctx.isInvalid) return;
      if (isExtensionMessage(msg)) {
        if (msg.type === 'SCAN_FORM') { sendResponse({ type: 'FORM_SCANNED', scan: autofill.scan() } satisfies PageMessage); return; }
        if (msg.type === 'ANSWER_FIELD') { sendResponse(autofill.answer(msg.fieldToken, msg.question, msg.value)); return; }
        const later = msg.type === 'AUTOFILL_FIELD' ? autofill.fill(msg.fieldToken, msg.value) : msg.type === 'ADD_ENTRY' ? autofill.addEntry(msg.token) : msg.type === 'KEEP_ENTRY' ? autofill.keepEntry(msg.token) : msg.type === 'UPLOAD_FILE' ? autofill.upload(msg.fieldToken, msg) : null;
        // 返回 true：告诉 Chrome 回复要等一会儿
        if (later) { void later.then(sendResponse, () => sendResponse({ type: 'FILL_RESULT', ok: false })); return true; }
      }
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
