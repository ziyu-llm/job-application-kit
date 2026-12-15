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
}
