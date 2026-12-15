import { useEffect, useRef, type ReactNode } from 'react';

/** 弹窗：用浏览器自带的 dialog，Esc 能关，关掉后焦点自己回到原处 */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!; const before = document.activeElement as HTMLElement | null;
    el.showModal();
    return () => { el.close(); if (before?.isConnected) before.focus(); };
  }, []);
  return <dialog className="dlg" ref={box} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === box.current) onClose(); }}><h3>{title}</h3>{children}</dialog>;
}
