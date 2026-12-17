import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Dialog } from './Dialog';

/** 填写用的弹窗：点外面不关；有没保存的内容时，按 Esc 先问一句。「取消」是明确不要了，直接关 */
export function FormDialog({ title, dirty, submit = '保存', disabled, onSave, onClose, children }: {
  title: string; dirty: boolean; submit?: string; disabled?: boolean; /** 返回 false = 没存成，弹窗留着 */ onSave: () => Promise<boolean>; onClose: () => void; children: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function save(event: FormEvent) {
    event.preventDefault(); if (saving) return;
    setSaving(true); setFailed(false);
    if (await onSave()) onClose(); else { setSaving(false); setFailed(true); }
  }
  return <Dialog title={title} className="form" onClose={() => dirty ? setAsking(true) : onClose()}>
    <form onSubmit={event => void save(event)}>
      <div className="ff2">{children}</div>
      {failed && <p role="alert" className="fail">保存失败，请重试。</p>}
      <div className="acts">{asking ? <><span className="ask" role="alert">有内容尚未保存</span>
        <button type="button" className="btn big2" onClick={onClose}>放弃修改</button><button type="button" className="btn pri big2" autoFocus onClick={() => setAsking(false)}>继续填写</button></>
        : <><button type="button" className="btn big2" onClick={onClose}>取消</button><button className="btn pri big2" disabled={disabled || saving}>{submit}</button></>}</div>
    </form>
  </Dialog>;
}
