import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

/** 「…」菜单：贴着按钮打开；点别处、滚动、Esc 都关上，Esc 关掉后焦点回到按钮；上下键选 */
export function Menu({ anchor, label, onClose, children }: { anchor: HTMLElement; label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const items = () => [...box.current!.querySelectorAll<HTMLButtonElement>('button')];
  useLayoutEffect(() => {
    const el = box.current!; const at = anchor.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(at.left, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.bottom + 4, innerHeight - el.offsetHeight - 8))}px`;
    items()[0]?.focus({ preventScroll: true });
  }, [anchor]);
  useEffect(() => {
    const outside = (event: Event) => { const at = event.target as Node; if (!box.current?.contains(at) && !anchor.contains(at)) onClose(); };
    document.addEventListener('pointerdown', outside); document.addEventListener('scroll', onClose, true); window.addEventListener('resize', onClose);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('scroll', onClose, true); window.removeEventListener('resize', onClose); };
  }, [anchor, onClose]);
  return <div className="menu" role="menu" aria-label={label} ref={box} onKeyDown={event => {
    const all = items(); const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(); anchor.focus(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); all[(at + 1) % all.length]?.focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); all[(at - 1 + all.length) % all.length]?.focus(); }
  }}>{children}</div>;
}
