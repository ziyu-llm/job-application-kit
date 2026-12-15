import { useEffect, useRef, type ReactNode } from 'react';
import { CloseIcon } from './Icon';

/** 弹窗：用浏览器自带的 dialog，Esc 能关（点外面不关，免得丢掉正在填的），关掉后焦点自己回到原处 */
export function Dialog({ title, wide, head, onClose, children }: { title: string; /** 放长文字用：更宽，顶边位置固定 */ wide?: boolean; /** 换掉标题那一行 */ head?: ReactNode; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!; const before = document.activeElement as HTMLElement | null;
    el.showModal();
    return () => { el.close(); if (before?.isConnected) before.focus(); };
  }, []);
  return <dialog className={`dlg${wide ? ' wide' : ''}`} ref={box} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}>{head ?? (wide ? <div className="hd"><h3>{title}</h3><button type="button" className="dots" aria-label="关闭" onClick={onClose}><CloseIcon /></button></div> : <h3>{title}</h3>)}{children}</dialog>;
}
