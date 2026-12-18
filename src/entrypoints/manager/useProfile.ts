// 个人资料：读、改了就存、别处改了跟着变。两个主页面同时改不同的地方都留得住（存的时候只放自己改过的，见 storage 的 saveProfile）。
import { useEffect, useRef, useState } from 'react';
import type { Profile } from '../../contracts';
import { readProfile, saveProfile, StaleProfileError, watchProfile } from '../../storage';

export function useProfile({ onEdit, onError }: { /** 开始存一次修改 */ onEdit: () => void; onError: (message: string) => void }) {
  const [profile, setProfile] = useState<Profile>();
  const [dirty, setDirty] = useState(false);
  const saveVersion = useRef(0);
  /** 这一页上次和本机一样时的资料。存的时候拿它对照，看出这一页改了哪几处 */
  const synced = useRef<Profile>(undefined);
  /** 正在存的次数：自己还在存的时候，收到的变化是自己前一次存的，不能拿来盖掉刚打的字 */
  const saving = useRef(0);
  // 另一个主页面改了资料，这边跟着显示新的
  // 收到通知后重新读一次，不用通知里带的那份：它可能是自己前一次存的，晚到了
  useEffect(() => watchProfile(() => {
    const version = saveVersion.current;
    // 读的这一会儿又打了字，就不换：换了会把刚打的字盖掉
    void readProfile().then(latest => { if (!saving.current && version === saveVersion.current) { synced.current = latest; setProfile(latest); } }).catch(() => {});
  }), []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  /** still：存之前在锁里核对本机现在的资料，不对就不存、抛出 StaleProfileError */
  async function change(next: Profile, still?: (latest: Profile) => boolean) {
    setProfile(next); setDirty(true); onEdit();
    const version = ++saveVersion.current;
    // 马上存，不等防抖定时器或关页事件。
    saving.current++;
    try {
      const saved = await saveProfile(() => synced.current ?? next, next, still);
      if (version === saveVersion.current) { synced.current = saved; setProfile(saved); setDirty(false); }
      // 存的时候又打了字：画面上还没有别处改的，对照用这一页自己的，否则下次存会把别处改的当成这边删的
      else synced.current = next;
      return true;
    } catch (problem) {
      if (problem instanceof StaleProfileError) { if (version === saveVersion.current) { void readProfile().then(load).catch(() => {}); setDirty(false); } throw problem; }
      if (version === saveVersion.current) onError('资料自动保存失败，请保持页面打开并重新修改后重试。');
      return false;
    } finally { saving.current--; }
  }
  /** 换成本机刚读到、刚导入的那份，不用再存 */
  function load(next: Profile) { synced.current = next; setProfile(next); setDirty(false); }
  return { profile, change, load };
}
