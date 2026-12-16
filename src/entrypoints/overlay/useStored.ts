import { useEffect, useState } from 'react';

/** 读本机存的一样东西，别处改了跟着变。还在读是 undefined；读不出来 failed 为真 */
export function useStored<T>(read: () => Promise<T>, watch: (changed: () => void) => () => void): { value: T | undefined; failed: boolean; retry: () => void } {
  const [value, setValue] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let active = true; let order = 0;
    const load = () => { const mine = ++order; read().then(next => { if (active && mine === order) { setValue(next); setFailed(false); } }, () => { if (active && mine === order) setFailed(true); }); };
    const stop = watch(load);
    load();
    return () => { active = false; stop(); };
  }, [turn]);
  return { value, failed, retry: () => { setFailed(false); setTurn(now => now + 1); } };
}
