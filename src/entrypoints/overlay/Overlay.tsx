// 浮窗：顶部能拖、中间随网页变、底部两个入口。照原型 app.html 的 ?p=side
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { managerHash, type ManagerRoute, type OverlayMessage } from '../../contracts';
import { useTheme } from '../../ui/theme';
import { OtherPage } from './OtherPage';
import '../../styles/intoai.css';
import './overlay.css';

export type OpenMain = (route: ManagerRoute) => { href: string; onClick: (event: MouseEvent) => void };
export const mainUrl = (route: ManagerRoute) => browser.runtime.getURL('/manager.html') + managerHash(route);
/** 主页面一律开在新标签页，正在看的网页不动 */
const openMain: OpenMain = route => ({ href: mainUrl(route), onClick: event => { event.preventDefault(); void browser.tabs.create({ url: mainUrl(route) }); } });

export function Overlay({ tabId }: { tabId: number }) {
  const [theme] = useTheme();
  const [blocked, setBlocked] = useState(false);
  const header = useRef<HTMLElement>(null); const body = useRef<HTMLDivElement>(null); const inner = useRef<HTMLDivElement>(null); const footer = useRef<HTMLElement>(null);
  /** 浏览器放大了几倍 */
  const zoom = useRef(1);
  const tell = (message: OverlayMessage) => void browser.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => {});

  useEffect(() => tell({ type: 'OVERLAY_THEME', theme }), [theme]);
  useEffect(() => {
    const changed = (info: { tabId: number; newZoomFactor: number }) => { if (info.tabId === tabId) zoom.current = info.newZoomFactor; };
    browser.tabs.onZoomChange.addListener(changed);
    void browser.tabs.getZoom(tabId).then(now => { zoom.current = now; }).catch(() => {});
    return () => browser.tabs.onZoomChange.removeListener(changed);
  }, [tabId]);
  // 内容多高就告诉外壳多高；外壳按窗口大小封顶，放不下的在中间那一块里滚动
  useLayoutEffect(() => {
    const parts = [header.current!, inner.current!, footer.current!];
    const measure = () => {
      const space = getComputedStyle(body.current!);
      tell({ type: 'OVERLAY_SIZE', height: parts.reduce((sum, part) => sum + part.getBoundingClientRect().height, 0) + (parseFloat(space.paddingTop) || 0) + (parseFloat(space.paddingBottom) || 0) });
    };
    const watcher = new ResizeObserver(measure);
    parts.forEach(part => watcher.observe(part));
    measure();
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = () => { setBlocked(true); clearTimeout(timer); timer = setTimeout(() => setBlocked(false), 5000); };
    window.addEventListener('overlay-blocked', show);
    return () => { clearTimeout(timer); window.removeEventListener('overlay-blocked', show); };
  }, []);

  /** 按住顶部拖动。浮窗自己在动，窗口里的坐标会跟着变，所以看屏幕坐标；屏幕坐标不跟着浏览器放大，要除回来 */
  function drag(event: PointerEvent<HTMLElement>) {
    if (event.button || (event.target as Element).closest('button')) return;
    const bar = event.currentTarget; const from = { x: event.screenX, y: event.screenY };
    const moved = (to: globalThis.PointerEvent) => ({ dx: (to.screenX - from.x) / zoom.current, dy: (to.screenY - from.y) / zoom.current });
    bar.setPointerCapture(event.pointerId);
    // 只点了一下不算拖：记了位置以后，窗口变宽就不再跟着右上角
    let dragging = false;
    const move = (next: globalThis.PointerEvent) => {
      const by = moved(next);
      if (!dragging) { if (Math.hypot(by.dx, by.dy) < 3) return; dragging = true; tell({ type: 'OVERLAY_DRAG', phase: 'start', dx: 0, dy: 0 }); }
      tell({ type: 'OVERLAY_DRAG', phase: 'move', ...by });
    };
    const end = (last: globalThis.PointerEvent) => {
      if (dragging) tell({ type: 'OVERLAY_DRAG', phase: 'end', ...moved(last) });
      bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end);
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  }

  return <aside className="pop" aria-label="IntoAI">
    <header ref={header} onPointerDown={drag}><b>IntoAI</b><button type="button" className="ib" data-always aria-label="关闭" title="关闭" onClick={() => void browser.runtime.sendMessage({ type: 'OVERLAY_CLOSE' } satisfies OverlayMessage)}><svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></header>
    <div className="popb" ref={body}><div ref={inner}>
      {blocked && <p role="alert" className="warn blocked">浮窗被网页内容遮挡，暂时无法操作。</p>}
      <OtherPage openMain={openMain} />
    </div></div>
    <footer ref={footer}>
      <a className="u" {...openMain({ page: 'resume' })}><svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20c.9-4 3.8-6 7.5-6s6.6 2 7.5 6" /></svg>我的资料</a>
      <a className="o" {...openMain({ page: 'board' })}>打开主页面<svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16L17 7M9.5 7H17v7.5" /></svg></a>
    </footer>
  </aside>;
}
