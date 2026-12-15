// 设置：API key、新岗位来源、外观、备份合成一页。旧网址 #key、#radar-settings、#backup 打开后滚到对应那一块
import { useEffect } from 'react';
import type { ManagerRoute, RadarData, StoredData, Theme } from '../../contracts';
import { BackupPanel } from './BackupPanel';
import { KeyPanel } from './KeyPanel';
import { RadarSourcePanel } from './RadarSourcePanel';
import './settings.css';

interface Props {
  page: ManagerRoute['page'];
  savedKey: string | null;
  onKey: (key: string | null) => void;
  radar?: RadarData;
  onRadar: (radar: RadarData) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  onRestore: (data: StoredData) => Promise<void>;
  /** 正在读取、识别简历：这时导入备份，识别完会把导入的内容盖掉 */
  resumeBusy: boolean;
  notify: (text: string) => void;
}
const SPOT: Partial<Record<ManagerRoute['page'], string>> = { 'radar-settings': 'set-radar', backup: 'set-backup' };

export function SettingsPage({ page, savedKey, onKey, radar, onRadar, theme, onTheme, onRestore, resumeBusy, notify }: Props) {
  useEffect(() => { const id = SPOT[page]; if (id) document.getElementById(id)?.scrollIntoView?.({ block: 'nearest' }); }, [page]);
  return <section aria-label="设置"><header className="top"><h1>设置</h1><span className="sub">数据仅存本机，自动保存</span></header>
    <div className="set2">
      <KeyPanel savedKey={savedKey} onSaved={onKey} notify={notify} />
      <RadarSourcePanel radar={radar} onSaved={onRadar} />
      <section className="tile" aria-label="外观"><h3>外观</h3><div className="row"><div><b>主题</b><span className="sub">同时应用于主页面和插件浮窗</span></div>
        <div className="seg" role="group" aria-label="主题">{([['dark', '深色'], ['light', '浅色']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={theme === value} onClick={() => onTheme(value)}>{label}</button>)}</div></div></section>
      <BackupPanel blocked={resumeBusy} onRestore={onRestore} notify={notify} />
    </div></section>;
}
