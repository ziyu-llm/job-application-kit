import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { CloseIcon } from './Icon';

/** 弹窗：用浏览器自带的 dialog，Esc 能关（点外面默认不关，免得丢掉正在填的），关掉后焦点自己回到原处 */
export function Dialog({ title, wide, className, outsideCloses, head, onClose, children }: { title: string; /** 放长文字用：更宽，顶边位置固定 */ wide?: boolean; className?: string; /** 只看不填的弹窗：点旁边空白也能关 */ outsideCloses?: boolean; /** 换掉标题那一行 */ head?: ReactNode; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const ask = useRef(onClose); ask.current = onClose;
  useEffect(() => {
    const el = box.current!; const before = document.activeElement as HTMLElement | null;
    el.showModal();
    // 连按两次 Esc，Chrome 不问就关。这边还没同意关的（例如有没保存的内容），重新打开
    const reopen = () => { if (box.current) { el.showModal(); ask.current(); } };
    el.addEventListener('close', reopen);
    return () => { el.removeEventListener('close', reopen); el.close(); if (before?.isConnected) before.focus(); };
  }, []);
  // 按下和松开都在外面才算，免得选文字时拖出去就关了
  const pressedOutside = useRef(false);
  function outside(event: MouseEvent) {
    const edge = box.current!.getBoundingClientRect();
    return event.target === box.current && (event.clientX < edge.left || event.clientX > edge.right || event.clientY < edge.top || event.clientY > edge.bottom);
  }
  return <dialog className={`dlg${wide ? ' wide' : ''}${className ? ` ${className}` : ''}`} ref={box} aria-label={title}
    onMouseDown={event => { pressedOutside.current = outside(event); }} onClick={event => { if (outsideCloses && pressedOutside.current && outside(event)) onClose(); }}
    onCancel={event => { event.preventDefault(); onClose(); }}>{head ?? (wide ? <div className="hd"><h3>{title}</h3><button type="button" className="dots" aria-label="关闭" onClick={onClose}><CloseIcon /></button></div> : <h3>{title}</h3>)}{children}</dialog>;
}
