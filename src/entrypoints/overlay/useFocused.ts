import { useEffect, useState } from 'react';
import { isExtensionMessage, type FocusedField } from '../../contracts';

export interface FocusedBox { field: FocusedField; frameId: number }
const SEARCH = /^(搜索|查找|search)/i;
/** 用户在网页上点中了哪个框。网站自己放进去的光标不算。只认自己这个标签页；网站的搜索框不算。网页换了就忘掉 */
export function useFocused(tabId: number, url: string | undefined): { focused: FocusedBox | null; forget: () => void } {
  const [focused, setFocused] = useState<FocusedBox | null>(null);
  useEffect(() => {
    setFocused(null);
    const heard = (message: unknown, sender: { tab?: { id?: number }; frameId?: number }) => {
      if (sender.tab?.id !== tabId || sender.frameId == null || !isExtensionMessage(message) || message.type !== 'FIELD_FOCUSED' || message.auto) return;
      const { type: _type, ...field } = message;
      if (field.inputType === 'search' || SEARCH.test(field.label || field.placeholder)) return;
      setFocused({ field, frameId: sender.frameId });
    };
    browser.runtime.onMessage.addListener(heard);
    return () => browser.runtime.onMessage.removeListener(heard);
  }, [tabId, url]);
  return { focused, forget: () => setFocused(null) };
}
