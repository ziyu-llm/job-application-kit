import { useRef, useState } from 'react';
import { backupFileName, backupSummary, makeBackup, parseBackup, summaryText, type ParsedBackup, type StoredData } from '../../contracts';
import { Dialog } from '../../ui/Dialog';
import { readBackupData, readManagerData } from './useManagerJobs';

type ImportPreview = { backup: Extract<ParsedBackup, { ok: true }>; current: string };

export function BackupPanel({ blocked, onRestore, notify }: { /** 正在识别简历，先不能导入 */ blocked: boolean; onRestore: (backup: StoredData) => Promise<void>; notify: (text: string) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(work: () => Promise<void>) {
    setBusy(true); setError('');
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '备份操作失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  function exportBackup() {
    return run(async () => {
      const backup = makeBackup(await readBackupData());
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName();
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      notify('备份已开始下载。');
    });
  }

  function inspect(file: File) {
    setPreview(undefined);
    return run(async () => {
      const parsed = parseBackup(await file.text());
      if (!parsed.ok) throw new Error(parsed.error);
      const current = summaryText(backupSummary(await readManagerData()));
      setPreview({ backup: parsed, current });
    });
  }

  const exportedAt = preview && new Date(preview.backup.exportedAt);
  const alert = error && <p className="fail" role="alert">{error}</p>;
  return <section className="tile" id="set-backup" aria-label="备份"><h3>备份</h3>
    <div className="row"><div><b>导出</b><span className="sub">将全部岗位和资料导出为一个文件，不包含 API key。</span></div><button type="button" className="btn" disabled={busy} onClick={exportBackup}>导出备份</button></div>
    <div className="row"><div><b>导入</b><span className="sub">{blocked ? '正在识别简历，完成后可导入。' : '导入将覆盖现有内容，覆盖前需核对。'}</span></div>
      <input type="file" hidden accept=".json,application/json" aria-label="备份 JSON 文件" ref={picker} disabled={busy || blocked} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void inspect(file);
      }} />
      <button type="button" className="btn" disabled={busy || blocked} onClick={() => picker.current?.click()}>选择备份文件</button></div>
    {!preview && alert}
    {preview && <Dialog title="核对备份内容" onClose={() => { if (!busy) { setPreview(undefined); setError(''); } }}><div className="bkp">
      <dl><dt>备份内容</dt><dd>{summaryText(preview.backup.summary)}{exportedAt && Number.isFinite(exportedAt.getTime()) && <small>导出于 <time dateTime={preview.backup.exportedAt}>{exportedAt.toLocaleDateString('zh-CN')}</time></small>}</dd>
        <dt>现有内容</dt><dd>{preview.current}</dd></dl>
      <p className="sub">{preview.backup.data.radar ? '导入将覆盖现有资料、岗位和新岗位，API key 不变。' : '导入将覆盖现有资料和岗位，新岗位和 API key 不变。'}</p>
      {preview.backup.lostFiles.length > 0 && <p className="fail" role="status">备份中缺少 {preview.backup.lostFiles.length} 份文件：{preview.backup.lostFiles.join('、')}。导入后需重新选择文件或保存定稿。</p>}
      {alert}
      <div className="acts"><button type="button" className="btn big2" disabled={busy} onClick={() => { setPreview(undefined); setError(''); }}>取消</button>
        <button type="button" className="btn pri big2" disabled={busy} onClick={() => run(async () => { await onRestore(preview.backup.data); setPreview(undefined); notify('备份已导入。'); })}>{busy ? '正在导入…' : '确认导入'}</button></div></div></Dialog>}
  </section>;
}
