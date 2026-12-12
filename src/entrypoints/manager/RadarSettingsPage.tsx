// 「设置 → 新岗位设置」：勾选岗位雷达查哪几家（v0.2 任务单 08）。默认都查；取消勾选的那家不再请求，它以前查到的岗位也不显示。
import { useState } from 'react';
import { RADAR_COMPANIES, type RadarData } from '../../contracts';
import { readRadar, writeRadar } from '../../storage';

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
      const current = await readRadar();
      const nextOff = new Set(current.off ?? []);
      if (checked) nextOff.delete(company); else nextOff.add(company);
      const next: RadarData = { ...current, off: RADAR_COMPANIES.filter(c => nextOff.has(c)) };
      await writeRadar(next);
      onSaved(next);
    } catch {
      setError('没存上，请重试。');
    } finally {
      setSaving(false);
    }
  }

  const count = RADAR_COMPANIES.filter(c => !off.has(c)).length;
  return <section aria-label="新岗位设置" className="radar-settings">
    <header className="page-head"><h1>新岗位设置</h1>
      <p className="mg-lead">在「新岗位」页点「查询近 14 天发布的岗位」时，去哪几家公司的官网查中国大陆的岗位。取消勾选的那家不再请求，它以前查到的岗位也先不显示；重新勾上就回来。</p>
    </header>
    <div className="paper settings-paper">
      <fieldset className="radar-companies" disabled={saving}><legend>查哪几家</legend>
        {RADAR_COMPANIES.map(company => <label key={company} className="radar-company">
          <input type="checkbox" checked={!off.has(company)} onChange={event => void toggle(company, event.target.checked)} />
          <span>{company}</span>
        </label>)}
      </fieldset>
      <p className="caption">{count === 0 ? '一家都没勾，「查询近 14 天发布的岗位」不会去查。' : `现在查 ${count} 家。改了马上生效，不用另外保存。`}以后会再加别的公司。</p>
      {error && <p role="alert" className="error note">{error}</p>}
    </div>
  </section>;
}
