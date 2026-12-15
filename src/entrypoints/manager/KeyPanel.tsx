import { useState } from 'react';
import { isPlausibleApiKey } from '../../contracts';
import { writeSettings } from '../../storage';
import { maskApiKey } from './model';

export function KeyPanel({ savedKey, onSaved, run, setNotice }: { savedKey: string | null; onSaved: (key: string | null) => void; run: (work: () => Promise<void>) => void; setNotice: (text: string) => void }) {
  const [keyInput, setKeyInput] = useState('');
  const [keyEditing, setKeyEditing] = useState(false);
  return <section aria-label="API key" className="key-panel"><header className="page-head"><h1>API key</h1><p className="mg-lead">用于调用 Claude 模型，仅保存在本机。</p></header><div className="paper settings-paper">
          {savedKey && !keyEditing ? <div className="key-saved"><output aria-label="已保存的 API key">{maskApiKey(savedKey)}</output><span className="saved">✓ 已保存</span><button type="button" className="secondary sm" onClick={() => setKeyEditing(true)}>更换 key</button><button type="button" className="secondary sm" onClick={() => run(async () => { await writeSettings({ apiKey: null }); onSaved(null); setKeyInput(''); setKeyEditing(false); setNotice('API key 已删除。'); })}>删除 key</button></div>
          : <form className="key-form" onSubmit={event => { event.preventDefault(); run(async () => {
            if (!isPlausibleApiKey(keyInput)) throw new Error('API key 格式不正确，请检查 sk-ant- 开头和完整内容。');
            const key = keyInput.trim(); await writeSettings({ apiKey: key }); onSaved(key); setKeyInput(''); setKeyEditing(false); setNotice('API key 已保存。');
          }); }}><label className="cell"><span>Claude API key</span><input aria-label="Claude API key" type="password" value={keyInput} autoComplete="off" spellCheck={false} onChange={event => setKeyInput(event.target.value)} placeholder="sk-ant-…" /></label><div className="btns"><button type="submit">保存 key</button>{savedKey && <button type="button" className="secondary" onClick={() => { setKeyInput(''); setKeyEditing(false); }}>取消更换</button>}</div></form>}
        </div></section>;
}
