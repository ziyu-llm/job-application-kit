import { useRef, useState } from 'react';
import { backupFileName, backupSummary, makeBackup, parseBackup, summaryText, type ParsedBackup, type StoredData } from '../../contracts';
import { readResumeFiles } from '../../storage';
import { readManagerData } from './useManagerJobs';

type ImportPreview = { backup: Extract<ParsedBackup, { ok: true }>; current: string };

export function BackupPanel({ onRestore }: { onRestore: (backup: StoredData) => Promise<void> }) {
  const picker = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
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
      const data = await readManagerData();
      const backup = makeBackup({ ...data, files: await readResumeFiles(data.profile, data.packs) });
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
      setNotice('备份已开始下载。');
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
  return <section className="backup-panel" aria-labelledby="backup-title">
    <header className="page-head">
      <h1 id="backup-title">备份</h1>
      <p className="mg-lead">导出个人资料和岗位，用于更换电脑或重装插件后恢复。</p>
    </header>
    <div className="paper backup-paper">
      {notice && <p className="note" role="status">{notice}</p>}
      {error && <p className="note error" role="alert">{error}</p>}
      <section className="backup-section" aria-label="导出备份">
        <div><h2>导出</h2><p>不包含 API key。</p></div>
        <button type="button" disabled={busy} onClick={exportBackup}>导出备份</button>
      </section>
      <section className="backup-section" aria-label="导入备份">
        <div><h2>导入</h2><p>导入前可核对备份内容。</p></div>
        <input type="file" className="file-input" accept=".json,application/json" aria-label="备份 JSON 文件" ref={picker} disabled={busy}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void inspect(file);
          }} />
        <button type="button" className="secondary" disabled={busy} onClick={() => picker.current?.click()}>选择备份文件</button>
      </section>
      {preview && <section className="backup-preview" aria-label="核对备份内容">
        <dl>
          <div><dt>备份内容</dt><dd>{summaryText(preview.backup.summary)}</dd>
            {exportedAt && Number.isFinite(exportedAt.getTime()) && <dd className="caption">导出于 <time dateTime={preview.backup.exportedAt}>{exportedAt.toLocaleDateString('zh-CN')}</time></dd>}
          </div>
          <div><dt>现有内容</dt><dd>{preview.current}</dd></div>
        </dl>
        <p>{preview.backup.data.radar ? '导入将覆盖现有资料、岗位和新岗位，API key 不变。' : '导入将覆盖现有资料和岗位，新岗位和 API key 不变。'}</p>
        <div className="btns">
          <button type="button" disabled={busy} onClick={() => run(async () => {
            await onRestore(preview.backup.data);
            setPreview(undefined);
            setNotice('备份已导入。');
          })}>确认导入</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => { setPreview(undefined); setError(''); }}>取消</button>
        </div>
      </section>}
    </div>
  </section>;
}
