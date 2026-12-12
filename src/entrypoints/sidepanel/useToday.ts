import { useEffect, useState } from 'react';
import { localDay } from '../../radar';

/** 本机今天。页面开着过了半夜、或者电脑睡了一夜再打开，跟着变，「今天新增」和 14 天的期限才不会停在昨天 */
export function useToday(): string {
  const [today, setToday] = useState(() => localDay());
  useEffect(() => {
    const check = () => setToday(localDay());
    const midnight = new Date(); midnight.setHours(24, 0, 1, 0);
    const timer = setTimeout(check, midnight.getTime() - Date.now());
    document.addEventListener('visibilitychange', check);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', check); };
  }, [today]);
  return today;
}
