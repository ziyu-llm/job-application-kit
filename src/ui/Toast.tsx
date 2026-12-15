import { useEffect } from 'react';

/** 屏幕下方的提示条。id 每次要不一样：连着两次同样的文字也要重新计时 */
export interface ToastData { id: number; text: string; /** 有就显示「撤销」 */ undo?: () => void }
/** 原型定的：5 秒后收起，撤销也在这 5 秒内 */
export const TOAST_MS = 5000;

export function Toast({ toast, onClose }: { toast: ToastData | null; onClose: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onClose, TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast?.id]);
  return <div aria-live="polite" role="status">{toast && <div className="toast" key={toast.id}><span>{toast.text}</span>
    {toast.undo && <button type="button" onClick={() => { toast.undo!(); onClose(); }}>撤销</button>}</div>}</div>;
}
