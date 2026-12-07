import { isExtensionMessage, type PageMessage } from '../contracts';
import type { createFieldController } from './fields';
import { detectPageLang, detectSelectionLang, getSelectionText } from './index';

/** Read the page only for supported requests; never change page or form contents. */
export function handleMessage(msg: unknown, doc: Document, win: Window, fields?: ReturnType<typeof createFieldController>): PageMessage | null {
  if (!isExtensionMessage(msg)) return null;

  switch (msg.type) {
    case 'FILL_FIELD':
      return fields?.fill(msg.fieldToken, msg.value) ?? { type: 'FILL_RESULT', ok: false, error: '请先点选要填的输入框' };
    case 'GET_SELECTION': {
      if (win.top !== win) return null;
      const text = getSelectionText(win);
      return {
        type: 'SELECTION_CAPTURED',
        text,
        url: doc.URL,
        pageTitle: doc.title,
        lang: detectSelectionLang(text, doc),
      };
    }
    case 'GET_PAGE_LANG':
      if (win.top !== win) return null;
      return { type: 'PAGE_LANG', url: doc.URL, lang: detectPageLang(doc) };
    default:
      // Page-to-panel messages are not requests.
      return null;
  }
}
