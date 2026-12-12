// 「设置 → 新岗位设置」：勾选岗位雷达查哪几家（v0.2 任务单 08）。默认都查；取消勾选的那家不再请求，它以前查到的岗位也不显示。
import { useState } from 'react';
import { RADAR_COMPANIES, type RadarData } from '../../contracts';
import { updateRadar } from '../../storage';

interface Props {
  /** 还在读本机数据时是 undefined */
  radar?: RadarData;
  onSaved: (radar: RadarData) => void;
}

export function RadarSettingsPage({ radar, onSaved }: Props) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!radar) return <section aria-label="新岗位设置"><p role="status">正在读取新岗位设置…</p></section>;
  const off = new Set(radar.off ?? []);

  async function toggle(company: string, checked: boolean) {
    setSaving(true); setError('');
    try {
      // 以本机现在存的为准（「查询近 14 天发布的岗位」可能正在别处写雷达数据），只改「不查哪几家」这一项
      onSaved(await updateRadar(current => {
        const nextOff = new Set(current.off ?? []);
        if (checked) nextOff.delete(company); else nextOff.add(company);
        return { ...current, off: RADAR_COMPANIES.filter(c => nextOff.has(c)) };
      }));
    } catch {
      setError('保存失败，请重试。');
    } finally {
      setSaving(false);
    }
  }

  const count = RADAR_COMPANIES.filter(c => !off.has(c)).length;
  return <section aria-label="新岗位设置" className="radar-settings">
    <header className="page-head"><h1>新岗位设置</h1>
      <p className="mg-lead">选择要查询的公司。仅包含中国大陆的正式岗位，不含实习和管理岗。</p>
    </header>
    <div className="paper settings-paper">
      <fieldset className="radar-companies" disabled={saving}><legend>公司</legend>
        {RADAR_COMPANIES.map(company => <label key={company} className="radar-company">
          <input type="checkbox" checked={!off.has(company)} onChange={event => void toggle(company, event.target.checked)} />
          <span>{company}</span>
        </label>)}
      </fieldset>
      <p className="caption">{count === 0 ? '请至少选择一家公司。' : `已选择 ${count} 家，修改自动保存。`}</p>
      {error && <p role="alert" className="error note">{error}</p>}
    </div>
  </section>;
}
