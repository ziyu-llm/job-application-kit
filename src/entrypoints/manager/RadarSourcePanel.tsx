// 设置里的「新岗位来源」：选岗位雷达查哪几家（v0.2 任务单 08）。默认都查；取消勾选的那家不再请求，它以前查到的岗位也不显示。
import { useState } from 'react';
import { RADAR_COMPANIES, type RadarData } from '../../contracts';
import { updateRadar } from '../../storage';
import { CompanyLogo } from '../../ui/CompanyLogo';

interface Props {
  /** 还在读本机数据时是 undefined */
  radar?: RadarData;
  onSaved: (radar: RadarData) => void;
}

export function RadarSourcePanel({ radar, onSaved }: Props) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!radar) return <section className="tile" id="set-radar" aria-label="新岗位来源"><h3>新岗位来源</h3><p role="status" className="sub">正在读取…</p></section>;
  const off = new Set(radar.off ?? []);

  async function toggle(company: string, checked: boolean) {
    setSaving(true); setError('');
    try {
      // 以本机现在存的为准（「查询新岗位」可能正在别处写雷达数据），只改「不查哪几家」这一项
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
  return <section className="tile" id="set-radar" aria-label="新岗位来源"><h3>新岗位来源</h3><p className="sub">选择要查询的公司。仅包含中国大陆的正式岗位，不含实习和管理岗。</p>
    <div>{RADAR_COMPANIES.map(company => <div key={company} className="row"><CompanyLogo company={company} /><div><b>{company}</b></div>
      <button type="button" role="switch" className="tg" aria-label={company} aria-checked={!off.has(company)} disabled={saving} onClick={() => void toggle(company, off.has(company))} /></div>)}</div>
    <p className={count ? 'sub' : 'warn'}>{count === 0 ? '请至少选择一家公司。' : `已选择 ${count} 家，修改自动保存。`}</p>
    {error && <p role="alert" className="fail">{error}</p>}
  </section>;
}
