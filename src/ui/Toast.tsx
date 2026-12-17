import { useCallback, useEffect, useRef, useState } from 'react';

/** 屏幕下方的提示条 */
interface ToastData { id: number; text: string; /** 有就显示「撤销」 */ undo?: () => void; /** 同一组只留最新一条 */ group?: string }
/** 原型定的：5 秒后收起，撤销也在这 5 秒内 */
export const TOAST_MS = 5000;

/**
 * 带「撤销」的各自待满 5 秒，后面再来提示也不会把它顶掉（不然删掉的岗位就找不回来了）；
 * 不带的只留最新一条。改简历时一条接一条地采用，给了 group，也只留最新一条（更早的用 ⌘Z 和「重新查看建议」）。
 */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const next = useRef(0);
  const notify = useCallback((text: string, undo?: () => void, group?: string) => {
    const id = ++next.current;
    setToasts(current => [...current.filter(item => item.undo && !(group && item.group === group)), { id, text, undo, group }]);
  }, []);
  const close = useCallback((id: number) => setToasts(current => current.filter(item => item.id !== id)), []);
  /** 开始新的操作：收起旧的结果提示，能撤销的留着 */
  const clearNotices = useCallback(() => setToasts(current => current.every(item => item.undo) ? current : current.filter(item => item.undo)), []);
  return { toasts, notify, close, clearNotices };
}

export const Toasts = ({ toasts, onClose }: { toasts: readonly ToastData[]; onClose: (id: number) => void }) =>
  <div className="toasts" role="status">{toasts.map(toast => <Toast key={toast.id} toast={toast} onClose={onClose} />)}</div>;

function Toast({ toast, onClose }: { toast: ToastData; onClose: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onClose(toast.id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast.id, onClose]);
  return <div className="toast"><span>{toast.text}</span>
    {toast.undo && <button type="button" onClick={() => { onClose(toast.id); toast.undo!(); }}>撤销</button>}</div>;
}
