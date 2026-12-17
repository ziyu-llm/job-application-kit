// 浮窗在网页里的外壳：只放一个 iframe，管位置、大小和「网页动不了它」。里面的内容是插件自己的页面，外壳碰不到资料。
// 跑在网页脚本的隔离环境里，每次打开由后台放进来（src/overlay/background.ts）。理由见 ADR 0009
import { isOverlayMessage, type OverlayMessage, type OverlayPos } from '../contracts/overlay';
import { overlayBox } from './place';

export interface OverlayHost { open(url: string, pos: OverlayPos, theme: 'dark' | 'light'): void; isOpen(): boolean; destroy(): void; repairs: number[] }
export interface HostRuntime {
  /** 插件重新加载后，Chrome 会把旧脚本手里的 runtime 拿走 */
  alive(): boolean;
  send(message: OverlayMessage): void;
  listen(callback: (message: unknown) => void): () => void;
}

export const OVERLAY_TAG = 'intoai-overlay';
const BORDER = { dark: 'rgba(245,245,247,.12)', light: 'rgba(29,29,31,.12)' };
const CARD = { dark: '#1d1d1f', light: '#ffffff' };
/** 10 秒里最多改回来、补回来这么多次。网页一直跟它抢就关掉，免得两边没完没了 */
const MAX_REPAIRS = 20;

export function createHost(runtime: HostRuntime, repairs: number[] = []): OverlayHost {
  let el: HTMLElement | null = null; let frame: HTMLIFrameElement | null = null;
  let pos: OverlayPos = null; let content = 320; let shown = false; let expected = ''; let hovered = false; let user: EventTarget | null = null;
  let dragFrom = { x: 0, y: 0 };
  let stops: (() => void)[] = [];

  const view = () => ({ width: document.documentElement?.clientWidth || window.innerWidth, height: window.innerHeight });
  const box = () => overlayBox(pos, content, view());

  function place() {
    if (!el || !frame) return;
    const at = box();
    // 全部写成 !important 的行内样式：网页的样式表盖不过它
    const rules: Record<string, string> = {
      all: 'initial', position: 'fixed', inset: 'auto', left: `${at.x}px`, top: `${at.y}px`, width: `${at.width}px`, height: `${at.height}px`,
      margin: '0', padding: '0', border: '0', background: 'none', overflow: 'visible', display: 'block', 'pointer-events': 'auto', 'z-index': '2147483647',
    };
    el.style.cssText = Object.entries(rules).map(([name, value]) => `${name}:${value}!important`).join(';');
    expected = el.getAttribute('style') ?? '';
    frame.style.height = `${at.height}px`;
  }
  function paint(theme: 'dark' | 'light') {
    if (!frame) return;
    frame.style.colorScheme = theme; frame.style.background = CARD[theme];
    frame.style.boxShadow = `0 0 0 1px ${BORDER[theme]},0 4px 12px rgba(0,0,0,.12),0 24px 60px rgba(0,0,0,.3)`;
  }
  /** 还能不能补；补得太勤就整个关掉 */
  function mayRepair(): boolean {
    const now = Date.now();
    while (repairs.length && now - repairs[0]! > 10_000) repairs.shift();
    repairs.push(now);
    if (repairs.length <= MAX_REPAIRS) return true;
    destroy(); runtime.send({ type: 'OVERLAY_CLOSE' });
    return false;
  }
  function lost() { if (!mayRepair()) return; destroy(); runtime.send({ type: 'OVERLAY_LOST' }); }

  /** 网页弹出原生对话框时，对话框外面的东西都点不动，要放进对话框里；关掉再放回来 */
  function home(): Element {
    try { return [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.documentElement; } catch { return document.documentElement; }
  }
  function settle() {
    if (!el) return;
    const to = home();
    if (!el.isConnected || !to) { lost(); return; }
    if (el.parentNode === to) return;
    // moveBefore 挪动时 iframe 不会重新加载，浮窗里填到一半的内容还在
    const move = (to as Element & { moveBefore?: (node: Node, before: Node | null) => void }).moveBefore;
    try { if (!move) throw new Error('moveBefore'); move.call(to, el, null); } catch { lost(); return; }
    // 重新显示一次，才会排到刚弹出的对话框上面
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  }
  /** 网页改了外壳的样式、属性，或者把它藏起来：改回去 */
  function restore() {
    if (!el?.isConnected) return;
    const strange = el.getAttributeNames().filter(name => name !== 'style' && name !== 'popover');
    const styled = el.getAttribute('style') === expected;
    if (!strange.length && styled && el.getAttribute('popover') === 'manual' && el.matches(':popover-open')) return;
    if (!mayRepair()) return;
    strange.forEach(name => el!.removeAttribute(name));
    if (el.getAttribute('popover') !== 'manual') el.setAttribute('popover', 'manual');
    place();
    if (!el.matches(':popover-open')) el.showPopover();
  }

  function listen(message: unknown) {
    if (!isOverlayMessage(message) || !frame) return;
    if (message.type === 'OVERLAY_THEME') paint(message.theme);
    else if (message.type === 'OVERLAY_HOVER') hovered = message.on;
    else if (message.type === 'OVERLAY_SIZE') {
      content = message.height; place();
      if (shown) return;
      // 知道多高以后才露出来，不会先闪一个空框
      shown = true; frame.style.visibility = 'visible';
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!calm) {
        frame.animate?.([{ opacity: 0, transform: 'scale(.94) translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.9,.3,1)' });
        requestAnimationFrame(() => { if (frame) frame.style.transition = 'height .22s cubic-bezier(.2,.8,.2,1)'; });
      }
    } else if (message.type === 'OVERLAY_DRAG') {
      if (message.phase === 'start') { const at = box(); dragFrom = { x: at.x, y: at.y }; return; }
      pos = { x: dragFrom.x + message.dx, y: dragFrom.y + message.dy };
      const at = box(); pos = { x: at.x, y: at.y }; place();
      if (message.phase === 'end') runtime.send({ type: 'OVERLAY_POS', pos });
    }
  }

  function destroy() {
    stops.forEach(stop => stop()); stops = [];
    el?.remove(); el = null; frame = null;
  }

  function open(url: string, at: OverlayPos, theme: 'dark' | 'light') {
    destroy();
    // 插件重新加载之前留下的、已经没人管的外壳
    document.querySelectorAll(OVERLAY_TAG).forEach(old => old.remove());
    pos = at; shown = false; hovered = false; user = document.activeElement;
    el = document.createElement(OVERLAY_TAG);
    el.setAttribute('popover', 'manual');
    const root = el.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    // 有的网站给所有弹层配了半透明的底，别让它把网页盖暗
    style.textContent = ':host::backdrop{display:none!important}iframe{display:block;width:100%;border:0;border-radius:20px;transform-origin:calc(100% - 40px) 0;visibility:hidden}';
    frame = document.createElement('iframe');
    frame.title = 'IntoAI'; frame.allow = 'clipboard-write'; frame.src = url;
    paint(theme);
    root.append(style, frame);
    place();
    home().append(el);
    el.showPopover();

    let loads = 0;
    // 网页能让任意 iframe 换地址。第二次加载就不是我们放的那一页了，换掉
    frame.addEventListener('load', () => { if (++loads > 1) lost(); });
    const guard = new MutationObserver(restore); guard.observe(el, { attributes: true });
    const page = new MutationObserver(settle); page.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    const toggled = (event: Event) => { if ((event as ToggleEvent).newState === 'closed') restore(); };
    el.addEventListener('toggle', toggled);
    window.addEventListener('resize', place);
    const back = (event: PageTransitionEvent) => { if (event.persisted) runtime.send({ type: 'OVERLAY_CHECK' }); };
    window.addEventListener('pageshow', back);
    // 有的网站对话框一发现光标离开就抢回来，浮窗里就打不了字。用户点进浮窗时，光标离开对话框这件事不告诉网页
    const onPage = () => { hovered = false; };
    window.addEventListener('pointermove', onPage, true);
    // 只管用户自己点进去的那个框。插件填写时也会让框得到、失去光标，那些照常告诉网页
    const entering = (event: FocusEvent) => { if (event.isTrusted) user = hovered ? null : event.target; };
    window.addEventListener('focusin', entering, true);
    const leaving = (event: FocusEvent) => {
      if (!event.isTrusted || event.target !== user) return;
      if (event.relatedTarget || !hovered || !(event.target instanceof Element)) return;
      if (event.target.closest('[role="dialog"],[role="alertdialog"],[aria-modal="true"]')) event.stopImmediatePropagation();
    };
    for (const type of ['blur', 'focusout'] as const) window.addEventListener(type, leaving, true);
    const unlisten = runtime.listen(listen);
    // 插件更新、重新加载以后，开着的浮窗已经失效，收掉
    const recheck = () => { if (!runtime.alive()) destroy(); };
    const pulse = setInterval(recheck, 2000);
    // 后台标签页里计时器会被 Chrome 放慢到一分钟一次：切回这个标签页、浮窗那一页发现自己失效时马上再看一次，失效的浮窗点不到
    // 鼠标在浮窗上时网页收不到事件，由浮窗那一页用 postMessage 叫一声
    const nudged = (event: MessageEvent) => { if (event.source === frame?.contentWindow && (event.data as { intoai?: string } | null)?.intoai === 'recheck') recheck(); };
    window.addEventListener('message', nudged); document.addEventListener('visibilitychange', recheck);
    stops = [() => window.removeEventListener('message', nudged), () => document.removeEventListener('visibilitychange', recheck), () => guard.disconnect(), () => page.disconnect(), () => window.removeEventListener('resize', place), () => window.removeEventListener('pageshow', back), () => window.removeEventListener('pointermove', onPage, true), () => window.removeEventListener('focusin', entering, true), () => { for (const type of ['blur', 'focusout'] as const) window.removeEventListener(type, leaving, true); }, unlisten, () => clearInterval(pulse)];
  }

  return { open, isOpen: () => !!el?.isConnected, destroy, repairs };
}
