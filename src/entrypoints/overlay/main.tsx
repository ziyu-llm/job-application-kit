import { createRoot } from 'react-dom/client';
import type { OverlayHello } from '../../contracts';
import { Overlay } from './Overlay';
import { guardClicks } from './guard';

// 网址后面带着一次性口令和深浅色，读完就擦掉
const [token = '', theme] = window.location.hash.slice(1).split('.');
window.history.replaceState(null, '', window.location.pathname);
document.documentElement.dataset.m = theme === 'light' ? 'light' : 'dark';

/** 后台认得这个口令、也在同一个标签页里，才显示内容。别的网站自己嵌进来的，什么都看不到 */
const hello = await browser.runtime.sendMessage({ type: 'OVERLAY_HELLO', token }).catch(() => null) as OverlayHello | null;
if (hello?.ok) {
  const root = document.getElementById('root')!;
  createRoot(root).render(<Overlay tabId={hello.tabId} />);
  guardClicks(root);
  // 插件重新加载以后这一页就失效了；网页那边的外壳要等计时器（后台标签页里一分钟一次）才收掉它。
  // 鼠标一移进来、一按键就叫外壳马上看一次（外壳自己判断插件还在不在，网页冒充这句也没用）
  const stale = () => { try { return !browser.runtime?.id; } catch { return true; } };
  for (const type of ['pointerover', 'pointerdown', 'keydown', 'focus'] as const) window.addEventListener(type, () => { if (stale()) window.parent.postMessage({ intoai: 'recheck' }, '*'); }, true);
}
