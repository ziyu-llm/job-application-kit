import { useState } from 'react';
import { isPlausibleApiKey } from '../../contracts';
import { writeSettings } from '../../storage';
import { maskApiKey } from './model';

export function KeyPanel({ savedKey, onSaved, notify }: { savedKey: string | null; onSaved: (key: string | null) => void; notify: (text: string) => void }) {
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(key: string | null) {
    setBusy(true); setError('');
    try { await writeSettings({ apiKey: key }); onSaved(key); setInput(''); setEditing(false); notify(key ? 'API key 已保存。' : 'API key 已删除。'); }
    catch { setError('保存失败，请重试。'); } finally { setBusy(false); }
  }
  return <section className="tile" id="set-key" aria-label="API key"><h3>API key{savedKey && <span className="ok2">已保存</span>}</h3><p className="sub">用于调用 Claude 模型，仅保存在本机。</p>
    {savedKey && !editing ? <div className="row"><div className="n"><output aria-label="已保存的 API key">{maskApiKey(savedKey)}</output></div><button type="button" className="btn" disabled={busy} onClick={() => setEditing(true)}>更换 key</button><button type="button" className="btn" disabled={busy} onClick={() => void save(null)}>删除 key</button></div>
      : <form className="keyf" onSubmit={event => {
        event.preventDefault();
        if (!isPlausibleApiKey(input)) { setError('API key 格式不正确，请检查 sk-ant- 开头和完整内容。'); return; }
        void save(input.trim());
      }}><label className="fd"><span>Claude API key</span><input aria-label="Claude API key" type="password" value={input} autoComplete="off" spellCheck={false} placeholder="sk-ant-…" onChange={event => setInput(event.target.value)} /></label>
        <div className="acts"><button className="btn pri" disabled={busy}>保存 key</button>{savedKey && <button type="button" className="btn" onClick={() => { setInput(''); setEditing(false); setError(''); }}>取消更换</button>}
          <a className="lnk" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">获取 API key</a></div></form>}
    {error && <p role="alert" className="fail">{error}</p>}
  </section>;
}
