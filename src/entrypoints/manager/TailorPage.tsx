// 改简历（v0.3 任务单 18）：左边是和 PDF 版式一样的纸，直接在上面改；右边一次一张建议卡片。改的规则在 contracts/paper.ts。
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  citationSources, composedText, decideOnPaper, finalFileName, finalOf, hasPaper, hasResume, isMatchV2, lowExperienceMessage, lowExperienceScore, pendingOn, PLACEHOLDER_PATTERN, lastCut, paperBasis, rebuildDraft, reopenOnPaper, printable, samePaper, withApplyStarted, withDraft, withResumeStep,
  type Job, type Lang, type ManagerRoute, type Profile, type ResumeDraft,
} from '../../contracts';
import { discardResumeFile, saveResumeFile, updateJobs } from '../../storage';
import { pad2 } from '../../radar';
import { Dialog } from '../../ui/Dialog';
import { companyName, roleName } from './JobDetail';
import { JobResumeTile } from './JobResumeTile';
import { PaperSheet } from './PaperSheet';
import { onScreen, rowOf, SuggestionCard, Wire } from './SuggestionCard';
import { Problem } from './problem';
import { useDraft, type DraftStep } from './useDraft';
import { useResumePdf, type Printer } from './useResumePdf';
import type { Tailoring } from './useTailoring';
import './tailor.css';

interface Props {
  job: Job; profile: Profile; tailoring: Tailoring; navigate: (route: ManagerRoute) => void;
  notify: (text: string, undo?: () => void, group?: string) => void; /** 测试里换成假的 */ printer?: () => Printer;
}
const LANGUAGE: Record<Lang, string> = { zh: '中文', en: '英文' };

export function TailorPage(props: Props) {
  const { job, tailoring: generator } = props;
  const [preferred, setPreferred] = useState<Lang>();
  const result = generator.results[job.id];
  // 上次选了一种语言、没生成成功：离开再回来，重试还用那一种
  const lang = job.resumeDraft?.doc.lang ?? preferred ?? (result?.error ? result.args?.[0] : undefined) ?? job.tailoring?.lang ?? job.lang;
  useEffect(() => { void updateJobs([job.id], withApplyStarted).catch(() => { /* 没记上也不影响改简历，保存定稿时会再记一次 */ }); }, [job.id]);
  return <Workspace key={lang} {...props} lang={lang} onLang={setPreferred} />;
}

function Workspace({ job, profile, tailoring: generator, navigate, notify, printer, lang, onLang }: Props & { lang: Lang; onLang: (lang?: Lang) => void }) {
  const [error, setError] = useState('');
  const [currentId, setCurrentId] = useState<string>();
  const [dialog, setDialog] = useState<'redo' | 'preview' | { swap: Lang } | { replace: 'save' | 'export' }>();
  const [redoLang, setRedoLang] = useState<Lang>(lang);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null); const still = useRef(0); const scrollTo = useRef<string>(undefined);
  const state = useDraft({ job, profile, lang, onError: setError }); const { draft } = state;
  const print = useResumePdf(printer);
  const jobId = job.id; const back = () => navigate({ page: 'job', jobId });

  const tailoring = job.tailoring?.lang === lang ? job.tailoring : undefined;
  const generating = generator.working.includes(jobId); const result = generator.results[jobId];
  const order = draft.doc.sections.flatMap(s => s.items.map(x => x.id));
  const place = (id: string) => { const at = order.indexOf(draft.marks[id]!.lines[0]!.id); return at < 0 ? order.length : at; };
  const shown = (tailoring?.changes ?? []).filter(c => draft.marks[c.id]).sort((a, b) => place(a.id) - place(b.id));
  const todo = pendingOn(draft, shown).map(c => shown.find(x => x.id === c.id)!); const current = todo.find(c => c.id === currentId) ?? todo[0];
  const listed = shown.filter(c => draft.done[c.id] || todo.includes(c));
  const hidden = (tailoring?.changes.length ?? 0) - shown.length;
  const sources = citationSources(profile); for (const source of [job.jd, ...job.interviewNotes]) sources.set(source.id, source);
  const cut = lastCut(draft);
  // 草稿拼好以后，资料里会印在简历上的内容又变了
  const basis = useMemo(() => paperBasis(profile, lang), [profile, lang]); const updated = state.touched && draft.basis !== basis && job.resumeKept?.[lang] !== basis;
  const ready = hasPaper(profile, lang) || !!job.resumeDraft;
  const final = finalOf(job);
  // 草稿已经换掉（重新生成过建议、换过语言），纸上是按新资料拼的，定稿还是旧的
  const finalLang = final?.doc.lang ?? lang; const finalBasis = useMemo(() => paperBasis(profile, finalLang), [profile, finalLang]); const finalOld = !state.touched && !!final && final.basis !== finalBasis && job.resumeKept?.[finalLang] !== finalBasis;
  const saved = final && samePaper(final.doc, draft.doc);
  const blanks = composedText(printable(draft.doc)).match(PLACEHOLDER_PATTERN)?.length ?? 0;
  const lowScore = isMatchV2(job.match) ? lowExperienceScore(job.match) : null;

  useEffect(() => {
    const id = scrollTo.current; scrollTo.current = undefined; const row = rowOf(box.current, id); if (!row || onScreen(row)) return;
    still.current = Date.now() + 900; row.scrollIntoView?.({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  const pick = (id: string | undefined, scroll = false) => { setCurrentId(id); if (scroll) scrollTo.current = id; };
  /** 连着的那句滚出屏幕、而屏幕里有另一条建议时，换成看得见的那条 */
  function followScroll() {
    if (Date.now() < still.current || onScreen(rowOf(box.current, current?.id))) return;
    const other = todo.find(c => onScreen(rowOf(box.current, c.id))); if (other) pick(other.id);
  }
  const undoable = (text: string, step: DraftStep) => notify(text, () => state.back(step), 'paper');
  function decide(use: boolean) {
    if (!current) return; const cut = use && !draft.marks[current.id]!.next.length;
    const at = todo.indexOf(current); pick((todo[at + 1] ?? todo[0])?.id, true);
    undoable(cut ? '已删除这一句' : use ? '已采用' : '未采用，保留原句', state.edit(decideOnPaper(state.current(), current.id, use)));
  }

  async function run(work: () => Promise<void>) {
    if (busy) return; setBusy(true); setError('');
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : '操作失败，请重试。'); } finally { setBusy(false); }
  }
  /** 存成定稿；exporting：同时下载。两处用的是同一个文件 */
  const finish = (exporting: boolean) => run(async () => {
    await state.flush(); const now: ResumeDraft = state.current(); const made = await print(now.doc);
    if (made.missing) throw new Error(missingText(made.missing));
    const file = new File([made.pdf], finalFileName(printable(now.doc).name, job.company), { type: 'application/pdf' });
    const resumeFile = await saveResumeFile(file); const savedAt = new Date().toISOString();
    const started = job.tailoring?.createdAt; let found = false;
    const store = updateJobs([jobId], latest => {
      found = true;
      // 排 PDF 时可能又改了字、别的页面也可能存过：草稿用存着的最新那份，这里只换定稿
      const draft = latest.resumeDraft ?? (latest.tailoring?.createdAt === started ? now : undefined);
      return withResumeStep(withApplyStarted({ ...(draft ? withDraft(latest, draft) : latest), resumeFile, finalResume: { doc: now.doc, basis: now.basis, fileId: resumeFile.id, savedAt } }), 'done');
    });
    await store.catch(async problem => { await discardResumeFile(resumeFile.id); throw problem; });
    if (!found) { await discardResumeFile(resumeFile.id); throw new Error('这个岗位已被删除，定稿没有保存。'); }
    if (exporting) download(file);
    setDialog(undefined); notify(exporting ? 'PDF 已导出，并保存为定稿' : '定稿已保存，网申将使用这一份');
  });
  // 用户自己选过专用文件的，换掉之前先问
  const store = (how: 'save' | 'export') => job.resumeFile && !final ? setDialog({ replace: how }) : void finish(how === 'export');

  function generate(to: Lang) { setDialog(undefined); setError(''); void state.flush().then(() => generator.generate(job, to)).then(made => { if (made) { onLang(undefined); setCurrentId(undefined); } }); }
  const changeLang = (to: Lang) => run(async () => {
    setDialog(undefined); await state.flush();
    await updateJobs([jobId], ({ resumeDraft: _replaced, ...latest }) => latest); onLang(to);
  });
  /** 资料更新了也不换：记下现在资料的样子，又变了才再提醒 */
  const keep = (which: Lang, now: string) => run(async () => { await updateJobs([jobId], latest => ({ ...latest, resumeKept: { ...latest.resumeKept, [which]: now } })); });
  const skip = () => run(async () => { await state.flush(); await updateJobs([jobId], latest => withResumeStep(withApplyStarted(latest), 'skipped')); back(); });
  const askRedo = () => { setRedoLang(lang); setDialog('redo'); };
  const picker = (value: Lang, onChange: (to: Lang) => void) => <label className="fd"><span>使用的资料</span><select aria-label="使用的资料" value={value} onChange={event => onChange(event.target.value as Lang)}><option value="zh">中文资料</option><option value="en">英文资料</option></select></label>;
  const wait = generating && <><p className="sub" role="status">正在生成修改建议，可切换到其他页面。</p><div className="pbar run" aria-hidden="true"><i /></div></>;
  const problem = !generating && result?.error && <Problem text={result.error} navigate={navigate} />;

  return <section className="tailor" aria-label="改简历">
    <button type="button" className="lnk back" onClick={back}>‹ 返回岗位</button>
    <header className="top"><h1>改简历</h1><span className="sub">{companyName(job)}，{roleName(job)}</span>
      {ready && <div className="rt"><span className="sub state" role="status">{saved ? <>定稿已保存，<time dateTime={final.savedAt}>{clock(final.savedAt)}</time></> : state.touched ? '草稿已自动保存，尚未存为定稿' : final ? '尚未存为定稿' : ''}</span>
        <button type="button" className="btn big2" onClick={() => setDialog('preview')}>预览 PDF</button><button type="button" className="btn big2" disabled={busy} onClick={() => store('save')}>保存定稿</button><button type="button" className="btn pri big2" disabled={busy} onClick={() => store('export')}>导出 PDF</button></div>}
    </header>
    {error && <p role="alert" className="fail tipline">{error}</p>}
    {lowScore !== null && !tailoring && <p className="warn tipline">{lowExperienceMessage(lowScore)}</p>}
    {blanks > 0 && <p className="warn tipline">简历里有 {blanks} 处【填：…】，提交前请补充或删除。</p>}
    {!!result?.dropped && <p className="sub tipline" role="status">有 {result.dropped} 条与原文不符，已移除。</p>}
    {ready && updated && <div className="tile rem" role="status"><p>{UPDATED[updateKind(draft.basis, basis)]}<span className="sub">重新生成后，已采用的建议会留着；你自己打字改过的地方会被换掉，点「撤销」能找回来。</span></p>
      <button type="button" className="btn" disabled={generating} onClick={() => keep(lang, basis)}>保持不变</button><button type="button" className="btn pri" disabled={generating} onClick={() => { undoable(updateKind(draft.basis, basis) === 'profile' ? '已用新资料重新生成' : '已重新生成', state.edit(rebuildDraft(profile, job, state.current()))); setCurrentId(undefined); }}>{updateKind(draft.basis, basis) === 'profile' ? '用新资料重新生成' : '重新生成'}</button></div>}
    {ready && finalOld && <div className="tile rem" role="status"><p>{FINAL_UPDATED[updateKind(final!.basis, finalBasis)]}<span className="sub">{updateKind(final!.basis, finalBasis) === 'profile' ? '下方简历使用新资料' : '下方简历是重新排的'}，保存定稿后，网申才会使用这一份。</span></p><button type="button" className="btn" disabled={busy} onClick={() => keep(finalLang, finalBasis)}>保持不变</button></div>}
    {hidden > 0 && <div className="tile rem" role="status"><p>有 {hidden} 条建议与现在的资料不符，已隐藏。</p><button type="button" className="btn" disabled={generating} onClick={askRedo}>重新生成</button></div>}
    {!ready ? <section className="tile"><div className="empty none"><b>请先填写{LANGUAGE[lang]}资料</b>{hasResume(profile, lang) && <p>{LANGUAGE[lang]}简历尚未识别出内容，请重新识别或手动填写。</p>}
      <button type="button" className="btn pri big2" onClick={() => navigate({ page: 'resume', lang })}>前往我的资料</button>
      {hasPaper(profile, lang === 'zh' ? 'en' : 'zh') && <button type="button" className="lnk" onClick={() => void changeLang(lang === 'zh' ? 'en' : 'zh')}>改用{LANGUAGE[lang === 'zh' ? 'en' : 'zh']}资料</button>}</div></section>
      : <div className="ws" ref={box}><div className="cvs"><PaperSheet draft={state} ids={shown.map(c => c.id)} currentId={current?.id} onPick={pick} onNotice={undoable} /></div>
        <aside className="sd" aria-label="修改建议和文件"><div className="sc">
          {!tailoring ? <section className="tile"><h3>生成修改建议</h3><p className="sub">根据岗位描述逐条给出建议，内容均来自你的资料。不生成也可以直接修改、导出。</p>
            {picker(lang, to => job.resumeDraft || state.touched ? setDialog({ swap: to }) : void changeLang(to))}{problem}{wait}
            <div className="acts"><button type="button" className="btn pri big2" disabled={generating} onClick={() => state.touched ? askRedo() : generate(lang)}>{generating ? '正在生成…' : problem ? '重试' : '生成修改建议'}</button></div></section>
            : <>{(problem || wait) && <section className="tile">{problem}{wait}{problem && <div className="acts"><button type="button" className="btn" onClick={() => generate(result.args?.[0] ?? lang)}>重试</button></div>}</section>}
              {current ? <SuggestionCard change={current} mark={draft.marks[current.id]!} handled={listed.length - todo.length} total={listed.length} sources={sources} onDecide={decide}
                onMove={todo.length > 1 ? step => pick(todo[(todo.indexOf(current) + step + todo.length) % todo.length]!.id, true) : undefined} />
                : <section className="tile sgdone" aria-label="修改建议"><h3>{listed.length ? `${listed.length} 条建议已处理完` : hidden ? '修改建议需重新生成' : '暂无修改建议'}</h3><p className="sub">简历上的文字可直接修改。</p>
                  <div className="acts"><button type="button" className="btn pri" onClick={() => setDialog('preview')}>预览 PDF</button></div></section>}</>}
          <div className="links">{cut && <button type="button" className="lnk" onClick={() => { state.edit(reopenOnPaper(state.current(), cut)); pick(cut, true); }}>恢复已删除的句子</button>}{tailoring && <button type="button" className="lnk" disabled={generating} onClick={askRedo}>重新生成或换一种语言</button>}<button type="button" className="lnk" disabled={busy} onClick={() => void skip()}>跳过此步</button></div>
          <JobResumeTile job={job} profile={profile} lang={lang} /></div></aside>
        <Wire box={box} currentId={current?.id} onScroll={followScroll} /></div>}
    {dialog === 'redo' && <Dialog title={tailoring ? '重新生成修改建议' : '生成修改建议'} onClose={() => setDialog(undefined)}>{picker(redoLang, setRedoLang)}
      {redoLang !== lang ? <p className="sub">生成后将换成{LANGUAGE[redoLang]}简历，{LANGUAGE[lang]}简历上的修改（包括生成期间的）不保留。已保存的定稿不变。</p>
        : (state.touched || listed.length > todo.length) && <p className="sub">生成后将替换现有的建议和简历上的修改。已保存的定稿不变。</p>}
      <div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(undefined)}>取消</button><button type="button" className="btn pri big2" disabled={generating} onClick={() => generate(redoLang)}>{tailoring ? '重新生成' : '生成'}</button></div></Dialog>}
    {typeof dialog === 'object' && 'swap' in dialog && <Dialog title={`改用${LANGUAGE[dialog.swap]}资料`} onClose={() => setDialog(undefined)}><p className="sub">简历上的修改将被替换，已保存的定稿不变。</p>
      <div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(undefined)}>取消</button><button type="button" className="btn pri big2" onClick={() => void changeLang(dialog.swap)}>替换</button></div></Dialog>}
    {typeof dialog === 'object' && 'replace' in dialog && <Dialog title="替换专用文件" onClose={() => setDialog(undefined)}><p className="sub">这个岗位已选择「{job.resumeFile?.name}」。保存定稿后，网申将改用定稿。</p>
      <div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(undefined)}>取消</button><button type="button" className="btn pri big2" disabled={busy} onClick={() => void finish(dialog.replace === 'export')}>替换</button></div></Dialog>}
    {dialog === 'preview' && <PdfPreview load={() => print(state.current().doc)} busy={busy} error={error} onExport={() => store('export')} onClose={() => setDialog(undefined)} />}
  </section>;
}

const clock = (at: string) => { const day = new Date(at); const time = `${pad2(day.getHours())}:${pad2(day.getMinutes())}`; return day.toDateString() === new Date().toDateString() ? time : `${pad2(day.getMonth() + 1)}-${pad2(day.getDate())} ${time}`; };
const missingText = (chars: readonly string[]) => `「${chars.slice(0, 5).join('」「')}」${chars.length > 5 ? `等 ${chars.length} 个字` : ''}无法印在 PDF 上，请在简历上删除或替换。`;
function download(file: File) {
  const url = URL.createObjectURL(file); const link = document.createElement('a'); link.href = url; link.download = file.name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * 拼草稿时的指纹和现在的不一样，是哪种变化：照原文排的指纹以「o:」开头（ADR 0012）。
 * 旧草稿是按类别拼的 → layout：简历改成照原简历排了；都是照原文排的 → imported：重新导入了简历；都由条目拼 → profile
 */
const updateKind = (then: string, now: string): 'layout' | 'imported' | 'profile' => (!now.startsWith('o:') ? 'profile' : then.startsWith('o:') ? 'imported' : 'layout');
const UPDATED = { layout: '这份简历是旧排法生成的，和你的原简历分段不一样。', imported: '导入的简历有更新，这份简历仍是原来的内容。', profile: '「我的资料」有更新，这份简历仍是原来的内容。' } as const;
const FINAL_UPDATED = { layout: '这份定稿是旧排法生成的，和你的原简历分段不一样。', imported: '导入的简历有更新，定稿仍是原来的内容。', profile: '「我的资料」有更新，定稿仍是原来的内容。' } as const;
/** 真 PDF，用 Chrome 自带的阅读器打开 */
function PdfPreview({ load, busy, error, onExport, onClose }: { load: () => ReturnType<ReturnType<typeof useResumePdf>>; busy: boolean; error: string; onExport: () => void; onClose: () => void }) {
  const [url, setUrl] = useState(''); const [problem, setProblem] = useState(''); const [canRetry, setCanRetry] = useState(false); const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false; let made = ''; setProblem('');
    load().then(result => { if (gone) return; if (result.missing) { setCanRetry(false); setProblem(missingText(result.missing)); } else { made = URL.createObjectURL(new Blob([result.pdf], { type: 'application/pdf' })); setUrl(made); } }, () => { if (gone) return; setCanRetry(true); setProblem('PDF 生成失败，请重试。'); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [attempt]);
  return <Dialog title="PDF 预览" className="pdfv" onClose={onClose} head={<div className="pvh"><h3>PDF 预览</h3>{error && <p role="alert" className="fail">{error}</p>}<button type="button" className="btn" onClick={onClose}>返回修改</button><button type="button" className="btn pri" disabled={busy || !url} onClick={onExport}>导出 PDF</button></div>}>
    {problem ? <div className="msg"><p role="alert">{problem}</p>{canRetry && <button type="button" className="btn" onClick={() => setAttempt(n => n + 1)}>重试</button>}</div>
      : url ? <iframe title="简历 PDF 预览" src={`${url}#navpanes=0&view=FitH`} /> : <div className="msg" role="status">正在生成 PDF…</div>}
  </Dialog>;
}
