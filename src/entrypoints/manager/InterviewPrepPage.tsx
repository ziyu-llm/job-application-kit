import { useEffect, useRef, useState } from 'react';
import {
  addInterviewNote, DRILL_GROUP_LABEL, groupOf, INTERVIEW_NOTES_MAX, isHttpUrl, JOB_GROUP_LABELS, jobScore, notesChangedSince, noteTitle,
  PREP_MARK_LABELS, prepCardKey, prepDeck, prepGroups, prepMarkCounts, removeInterviewNote, setPrepMark, withoutRecording,
  type InterviewPack, type Job, type ManagerRoute, type PrepDeckScope, type PrepMark, type Source,
} from '../../contracts';
import { updateJobs } from '../../storage';
import { Dialog } from '../../ui/Dialog';
import { ScoreRing } from '../../ui/ScoreRing';
import { companyName, roleName } from './JobDetail';
import { PrepCard, PrepDialog, PrepTile } from './PrepCard';
import { Problem } from './problem';
import type { InterviewPackGenerator } from './useInterviewPack';
import './prep.css';

interface Props {
  jobs?: Job[];
  loadError: string;
  /** 网址里指定的岗位；没有就看第一个 */
  jobId?: string;
  generator: InterviewPackGenerator;
  navigate: (route: ManagerRoute) => void;
  notify: (text: string, undo?: () => void) => void;
}

export function InterviewPrepPage({ jobs, loadError, jobId, generator, navigate, notify }: Props) {
  const [adding, setAdding] = useState<string>();
  const all = jobs ?? [];
  const asked = all.find(job => job.id === jobId);
  // 面试中的排在前面；已经有题库的、从岗位详情点过来的，不在面试中也列出来
  const list = all.filter(job => groupOf(job) === 'interviewing' || job.interviewPack || job === asked)
    .sort((a, b) => Number(groupOf(b) === 'interviewing') - Number(groupOf(a) === 'interviewing'));
  const job = jobId ? asked : list[0];
  const status = (item: Job) => [groupOf(item) !== 'interviewing' && JOB_GROUP_LABELS[groupOf(item)],
    generator.working.includes(item.id) ? '正在生成题库' : item.interviewPack ? '题库已生成' : item.interviewNotes.length ? `已添加 ${item.interviewNotes.length} 篇面经` : '未准备'].filter(Boolean).join('，');
  const picker = <section className="tile" aria-label="选择岗位"><h3>准备面试的岗位<span className="sub">{list.length} 个</span></h3>
    {loadError ? <p role="alert" className="fail">{loadError}</p> : !jobs ? <p className="sub" role="status">正在读取投递记录…</p>
      : list.length ? list.map(item => <button type="button" key={item.id} className="nr" title={`${companyName(item)}，${roleName(item)}`} aria-current={item === job ? 'true' : undefined} onClick={() => navigate({ page: 'prep', jobId: item.id })}>
        {jobScore(item) === null ? <span className="ring none">—</span> : <ScoreRing score={jobScore(item)!} />}<div><b>{companyName(item)}</b><span className="meta">{roleName(item)}</span><span className="meta">{status(item)}</span></div></button>)
        : <div className="empty">暂无面试中的岗位<div className="acts"><button type="button" className="btn" onClick={() => navigate({ page: 'jobs' })}>前往我的投递</button></div></div>}
    <p className="sub foot">投递进度为「面试中」的岗位显示在这里</p></section>;
  // 换岗位、换了新题库，练习和筛选都从头来
  // 添加面经的弹窗放在外面：写到一半题库生成好了，正在写的不能丢
  return <><JobPrep key={`${job?.id}:${job?.interviewPack?.createdAt}`} job={job} missing={!!jobs && !!jobId && !asked} picker={picker} onAdd={() => setAdding(job?.id)} generator={generator} navigate={navigate} notify={notify} />
    {job && adding === job.id && <AddNote job={job} onClose={() => setAdding(undefined)} onSaved={() => { setAdding(undefined); notify('面经已保存'); }} />}</>;
}

function JobPrep({ job, missing, picker, onAdd, generator, navigate, notify }: Pick<Props, 'generator' | 'navigate' | 'notify'> & { job?: Job; missing: boolean; picker: React.ReactNode; onAdd: () => void }) {
  const [scope, setScope] = useState<PrepDeckScope>('all');
  const [practice, setPractice] = useState<{ scope: PrepDeckScope; index: number } | null>(null);
  /** 点开看的是当前筛选里的第几张 */
  const [open, setOpen] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const pack = job?.interviewPack;
  const deck = pack ? prepDeck(pack, 'all') : [];
  const shown = pack ? prepDeck(pack, scope) : [];
  if (job && pack && practice) return <Practice job={job} pack={pack} scope={practice.scope} start={practice.index} notify={notify} onExit={() => setPractice(null)} />;

  const busy = !!job && generator.working.includes(job.id);
  const result = job && generator.results[job.id];
  const changes = job ? notesChangedSince(job) : { added: 0, removed: 0 };
  const made = new Date(pack?.createdAt ?? '');
  const ok = pack ? prepMarkCounts(pack).ok : 0;
  const groups = pack ? [{ key: 'all' as PrepDeckScope, label: '全部', count: deck.length },
    ...prepGroups(pack).map(group => ({ key: group.key as PrepDeckScope, label: group.label, count: group.questions.length })),
    ...(pack.drillDowns.length ? [{ key: 'drill' as PrepDeckScope, label: DRILL_GROUP_LABEL, count: pack.drillDowns.length }] : [])] : [];
  const generate = () => { setConfirm(false); if (job) void generator.generate(job); };
  const waiting = busy && <><p className="sub" role="status">正在生成模拟面试题库，可切换到其他页面。</p><div className="pbar run" aria-hidden="true"><i /></div></>;
  const problem = result?.error && <Problem text={result.error} navigate={navigate} />;

  return <section className="prep" aria-label="面试准备">
    <header className="top"><h1>面试准备</h1>
      {job && <span className="sub">{companyName(job)}，{roleName(job)}{pack && <>，{deck.length} 道模拟题{!Number.isNaN(made.getTime()) && `，生成于 ${made.getMonth() + 1}/${made.getDate()}`}{ok > 0 && `，已掌握 ${ok} 道`}</>}</span>}
      {pack && <div className="rt"><button type="button" className="btn big2" disabled={busy} onClick={() => setConfirm(true)}>{busy ? '正在生成…' : '重新生成'}</button>
        {deck.length > 0 && <button type="button" className="btn pri big2" onClick={() => setPractice({ scope, index: 0 })}>开始练习</button>}</div>}
    </header>
    <div className="grid">
      <div className="left">{picker}{job && <Notes job={job} notify={notify} onAdd={onAdd} />}</div>
      <div className="right">
        {missing && <section className="tile"><div className="empty"><b>这个岗位已不存在</b></div></section>}
        {job && pack && <>
          {(waiting || problem) && <section className="tile note">{waiting}{problem}</section>}
          {!!result?.dropped && <p className="sub tipline" role="status">有 {result.dropped} 道题缺少依据，已移除。</p>}
          {(changes.added > 0 || changes.removed > 0) && <p className="warn tipline changed" role="status">题库生成后{[changes.added && `新增 ${changes.added} 篇`, changes.removed && `删除 ${changes.removed} 篇`].filter(Boolean).join('、')}面经，重新生成后生效。</p>}
          {deck.length ? <><div className="tabs"><div className="seg" role="group" aria-label="题目类型">{groups.map(group => <button type="button" key={group.key} aria-pressed={scope === group.key} onClick={() => setScope(group.key)}>{group.label}<span className="n">{group.count}</span></button>)}</div></div>
            <div className="fw">{shown.map((card, index) => { const key = prepCardKey(card); return <PrepTile key={key} card={card} mark={pack.marks?.[key]} onOpen={() => setOpen(index)} />; })}</div></>
            : <section className="tile"><div className="empty tall"><b>未生成可用的题目</b>可添加面经后重新生成。</div></section>}
        </>}
        {job && !pack && <section className="tile"><div className="empty tall"><b>{companyName(job)} 尚未开始准备</b>
          面经为可选项。未添加面经也可生成题库，但题目针对性较弱。{waiting}{problem}
          <div className="acts"><button type="button" className="btn big2" onClick={onAdd}>添加面经</button><button type="button" className="btn pri big2" disabled={busy} onClick={generate}>{busy ? '正在生成…' : problem ? '重试' : '生成模拟面试题库'}</button></div></div></section>}
      </div>
    </div>
    {pack && open !== null && shown[open] && <PrepDialog deck={shown} index={open} lang={pack.lang} marks={pack.marks ?? {}} onMove={setOpen} onClose={() => setOpen(null)} onPractice={() => { setOpen(null); setPractice({ scope, index: open }); }} />}
    {confirm && <Dialog title="重新生成题库" onClose={() => setConfirm(false)}><p>生成后将替换当前题库，练习标记一并清空。</p><div className="acts"><button type="button" className="btn big2" onClick={() => setConfirm(false)}>取消</button><button type="button" className="btn pri big2" onClick={generate}>重新生成</button></div></Dialog>}
  </section>;
}

/** 收了哪几篇面经：能看全文、打开原文、删除（能撤销） */
function Notes({ job, notify, onAdd }: { job: Job; notify: Props['notify']; onAdd: () => void }) {
  const [reading, setReading] = useState<Source>();
  const [error, setError] = useState('');
  async function remove(note: Source) {
    const at = job.interviewNotes.indexOf(note);
    setError('');
    try { await updateJobs([job.id], latest => removeInterviewNote(latest, note.id)); } catch { setError('删除失败，请重试。'); return; }
    const undo = () => void updateJobs([job.id], latest => latest.interviewNotes.some(item => item.id === note.id) ? latest
      : withoutRecording({ ...latest, interviewNotes: [...latest.interviewNotes.slice(0, at), note, ...latest.interviewNotes.slice(at)] })).catch(() => notify('撤销失败，请重试。', undo));
    notify('已删除面经', undo);
  }
  return <section className="tile notes" aria-label="面经"><h3>面经<span className="sub">已收 {job.interviewNotes.length} 篇，可选</span></h3>
    {job.interviewNotes.length > 0 && <ul>{job.interviewNotes.map(note => <li key={note.id}><button type="button" className="name" title={noteTitle(note, 80)} onClick={() => setReading(note)}>{noteTitle(note)}</button>
      {note.url && isHttpUrl(note.url) && <a className="lnk" href={note.url.trim()} target="_blank" rel="noreferrer" aria-label={`打开原文：${noteTitle(note)}`}>原文</a>}
      <button type="button" className="lnk del" aria-label={`删除面经：${noteTitle(note)}`} onClick={() => void remove(note)}>删除</button></li>)}</ul>}
    {error && <p role="alert" className="fail">{error}</p>}
    <div className="acts"><button type="button" className="lnk" disabled={job.interviewNotes.length >= INTERVIEW_NOTES_MAX} onClick={onAdd}>＋ 添加</button>{job.interviewNotes.length >= INTERVIEW_NOTES_MAX && <span className="sub">最多 {INTERVIEW_NOTES_MAX} 篇</span>}</div>
    {reading && <Dialog wide title="面经" onClose={() => setReading(undefined)}><pre className="raw">{reading.text}</pre></Dialog>}
  </section>;
}

function AddNote({ job, onClose, onSaved }: { job: Job; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(''); const [url, setUrl] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setError('');
    try { const id = crypto.randomUUID(); await updateJobs([job.id], latest => addInterviewNote(latest, { text, url }, id)); onSaved(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : '保存失败，请重试。'); setBusy(false); }
  }
  return <Dialog title="添加面经" onClose={onClose}><form className="addnote" onSubmit={event => { event.preventDefault(); if (!busy) void save(); }}>
    <label className="fd"><span>面经内容</span><textarea aria-label="面经内容" rows={9} value={text} onChange={event => setText(event.target.value)} /></label>
    <label className="fd"><span>原文链接（可选）</span><input value={url} onChange={event => setUrl(event.target.value)} /></label>
    <p className="sub">已收 {job.interviewNotes.length} 篇，最多 {INTERVIEW_NOTES_MAX} 篇</p>
    {error && <p role="alert" className="fail">{error}</p>}
    <div className="acts"><button type="button" className="btn big2" onClick={onClose}>取消</button><button type="submit" className="btn pri big2" disabled={busy}>保存</button></div></form></Dialog>;
}

/** 练习模式：一次一张大卡，标「已掌握 / 待巩固」后自动到下一张 */
function Practice({ job, pack, scope, start, notify, onExit }: { job: Job; pack: InterviewPack; scope: PrepDeckScope; start: number; notify: Props['notify']; onExit: () => void }) {
  const [index, setIndex] = useState(start);
  const [flipped, setFlipped] = useState(false);
  const saving = useRef(false);
  const deck = prepDeck(pack, scope);
  const card = deck[index];
  const marks = pack.marks ?? {};
  const count = (mark: PrepMark, all = marks) => deck.filter(item => all[prepCardKey(item)] === mark).length;
  function move(to: number) { if (to >= 0 && to < deck.length) { setFlipped(false); setIndex(to); } }
  async function rate(mark: PrepMark) {
    if (saving.current || !card) return;
    saving.current = true;
    const key = prepCardKey(card);
    try {
      await updateJobs([job.id], latest => setPrepMark(latest, pack.createdAt, key, mark));
      if (index + 1 < deck.length) move(index + 1);
      else { const done = { ...marks, [key]: mark }; notify(`本轮练习完成：已掌握 ${count('ok', done)} 道，待巩固 ${count('again', done)} 道`); onExit(); }
    } catch { notify('标记未保存，请重试。'); }
    finally { saving.current = false; }
  }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as Element | null;
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || target?.closest?.('input, textarea, select, dialog')) return;
      if (event.key === 'ArrowRight') move(index + 1);
      else if (event.key === 'ArrowLeft') move(index - 1);
      else if (event.key === '1') void rate('again');
      else if (event.key === '2') void rate('ok');
      // 焦点在按钮上时空格是按那个按钮，不翻面
      else if (event.key === ' ' && !target?.closest?.('button, a')) { event.preventDefault(); setFlipped(current => !current); }
      else if (event.key === 'Escape') onExit();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  if (!card) return null;
  return <section className="prac" aria-label="练习模式">
    <div className="top"><button type="button" className="lnk" onClick={onExit}>‹ 退出练习</button><span className="sub rt">{companyName(job)}，{roleName(job)}</span></div>
    <div className="pdots">{deck.map((item, at) => { const mark = marks[prepCardKey(item)]; return <button type="button" key={prepCardKey(item)} className={mark} title={`第 ${at + 1} 题`} aria-label={`第 ${at + 1} 题${mark ? `，${PREP_MARK_LABELS[mark]}` : ''}`} aria-current={at === index ? 'true' : undefined} onClick={() => move(at)} />; })}
      <span className="sub count" role="status">第 {index + 1} / {deck.length} 题，已掌握 {count('ok')} 道</span></div>
    <PrepCard key={prepCardKey(card)} card={card} lang={pack.lang} mark={marks[prepCardKey(card)]} flipped={flipped} onFlip={() => setFlipped(!flipped)} />
    <p className="sub hint">点击卡片翻面。快捷键：← → 切换，空格翻面，1 待巩固，2 已掌握</p>
    <div className="pbtn"><button type="button" className="btn big2" disabled={index === 0} onClick={() => move(index - 1)}>上一题</button><button type="button" className="btn big2 again" onClick={() => void rate('again')}>待巩固</button><button type="button" className="btn pri big2" onClick={() => void rate('ok')}>已掌握</button><button type="button" className="btn big2" disabled={index === deck.length - 1} onClick={() => move(index + 1)}>下一题</button></div>
  </section>;
}
