import { Fragment, useEffect, useRef, useState } from 'react';
import {
  canAccept, canCopyDecidedText, CHANGE_DECISION_LABELS, changeDecision, changeLocationLabel, changeNeedsAction, decidedChangeText, decidedResumeText,
  decisionCounts, fieldSegments, findingKey, isMatchV2, lowExperienceMessage, lowExperienceScore, mapChangesToFields, MissingResumeError, profileToSources, sectionHeadings,
  setChangeDecision, tailoringStale, unresolvedFindings, visibleChanges, withApplyStarted, withResumeStep, withTailoring, withoutBullet,
  type ChangeDecision, type ChangeLine, type ChangeSpot, type Job, type EngineApi, type EngineOptions, type Lang, type Profile, type SourceKind, type TailoringChange,
} from '../../contracts';
import { readProfile, readSettings } from '../../storage';
import { ResumeEntryContent, ResumeFieldContent, ResumeSections, resumeEntries } from './ResumePaper';
import { updateJobs } from './useManagerJobs';

interface Props {
  job: Job;
  profile: Profile;
  engineFactory: (options: EngineOptions) => EngineApi;
  onBack: () => void;
}

const SOURCE_NAMES: Record<SourceKind, string> = {
  resume: '简历原文', profile_field: '个人资料', profile_thought: '我的想法',
  deep_notes: '深度履历', jd: '岗位描述', interview_note: '面经',
};

export function TailorPage({ job, profile, engineFactory, onBack }: Props) {
  const [preferredLang, setPreferredLang] = useState<Lang>();
  const [activeId, setActiveId] = useState<string>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const marks = useRef(new Map<string, HTMLSpanElement>());
  const rail = useRef<HTMLElement>(null);
  const tailoring = job.tailoring;
  const lang = preferredLang ?? tailoring?.lang ?? job.lang;
  const resumeLang = tailoring?.lang ?? lang;
  const resume = profile.resumes[resumeLang];
  const text = resume?.text ?? '';
  const list = tailoring ? visibleChanges(tailoring, text) : [];
  const selected = list.find(change => change.id === activeId) ?? list[0];
  const position = selected ? list.indexOf(selected) : 0;
  const stale = tailoring && tailoringStale(tailoring, resume);
  const counts = decisionCounts(job, text);
  const blocked = list.filter(change => changeNeedsAction(job, change)).length;
  const mayCopy = !!resume && canCopyDecidedText(job, text);
  const lowScore = isMatchV2(job.match) ? lowExperienceScore(job.match) : null;
  const jobId = job.id;
  const entries = resumeEntries(profile, resumeLang);
  const changeMap = mapChangesToFields(profile, resumeLang, list);
  /** 每一段用简历原文里写的标题；原文里找不到的段退回统一叫法（任务单 06） */
  const headings = sectionHeadings(profile, resumeLang);
  const byField = new Map<string, ChangeSpot[]>();
  for (const spot of Object.values(changeMap.spots)) {
    const fieldSpots = byField.get(spot.fieldId) ?? [];
    fieldSpots.push(spot);
    byField.set(spot.fieldId, fieldSpots);
  }
  const changeIndex = new Map(list.map((change, index) => [change.id, index]));
  const sourceNames = new Map([...profileToSources(profile), job.jd, ...job.interviewNotes].map(source => [source.id, SOURCE_NAMES[source.kind]]));

  useEffect(() => {
    void updateJobs([jobId], withApplyStarted).catch(() => setError('没能保存投递进度，请重新打开改简历页。'));
  }, [jobId]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await work(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : '操作失败，请重试。'); }
    finally { setBusy(false); }
  }
  function select(change: TailoringChange, scroll = false) {
    setActiveId(change.id);
    if (scroll) marks.current.get(change.id)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }
  function renderMark(id: string, original: string) {
    const index = changeIndex.get(id);
    const change = index === undefined ? undefined : list[index];
    if (!change || index === undefined) return original;
    const decision = changeDecision(job, change);
    const blocked = changeNeedsAction(job, change);
    return <span role="button" tabIndex={0} className="revision-mark" data-state={blocked ? 'blocked' : decision ?? 'pending'}
      aria-pressed={selected?.id === id} aria-label={`查看第 ${index + 1} 条改动`}
      ref={mark => { if (mark) marks.current.set(id, mark); else marks.current.delete(id); }}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
        if (event.key === 'Enter' && !event.repeat) event.currentTarget.click();
      }}
      onKeyUp={event => { if (event.key === ' ') event.currentTarget.click(); }}
      onClick={() => {
        select(change);
        if (window.matchMedia('(max-width: 1100px)').matches) rail.current?.scrollIntoView?.({ block: 'start' });
      }}>
      <span className="revision-number">{index + 1}</span>
      {decision && !blocked ? <span className="revision-decided">{withoutBullet(decidedChangeText(job, change)) || '已删掉'}</span>
        : <><del>{original}</del>{change.after ? <ins>{withoutBullet(change.after.text)}</ins> : <span className="revision-cut">建议删掉</span>}</>}
    </span>;
  }
  function renderLineContent(line: ChangeLine) {
    return fieldSegments(text.slice(line.start, line.end), line.spots).map((segment, index) =>
      <Fragment key={segment.changeId ?? index}>{segment.changeId === null ? segment.text : renderMark(segment.changeId, segment.text)}</Fragment>,
    );
  }
  function renderLines(lines: ChangeLine[]) {
    return lines.map(line => <p className="revision-line" key={line.start}>{renderLineContent(line)}</p>);
  }
  function generate(targetLang = lang) {
    return run(async () => {
      const [settings, latestProfile] = await Promise.all([readSettings(), readProfile()]);
      if (!latestProfile.resumes[targetLang]) throw new MissingResumeError(targetLang);
      if (!settings.apiKey) throw new Error('请先在管理页填写 API key。');
      const result = await engineFactory({ apiKey: settings.apiKey }).buildTailoring({ jd: job.jd, profile: latestProfile, lang: targetLang });
      await updateJobs([jobId], latest => withTailoring(latest, result));
      setPreferredLang(undefined);
      setActiveId(undefined);
      if (result.dropped > 0) setNotice(`有 ${result.dropped} 条对不上原文，已丢掉。`);
    });
  }
  function changeLatest(change: TailoringChange, update: (latest: Job, current: TailoringChange) => Job) {
    return run(() => updateJobs([jobId], latest => {
      const current = latest.tailoring?.changes.find(item => item.id === change.id && item.before === change.before);
      if (!current || latest.tailoring?.createdAt !== tailoring?.createdAt) throw new Error('改动清单已更新，请重新选择这条改动。');
      return update(latest, current);
    }));
  }
  function decide(change: TailoringChange, decision: ChangeDecision, userText?: string) {
    return changeLatest(change, (latest, current) => {
      const next = userText === undefined && changeDecision(latest, current) === decision ? null : decision;
      if (next === 'accept' && !canAccept(latest, current)) throw new Error('先确认放行，才能采用这条改动。');
      return setChangeDecision(latest, current.id, next, userText);
    });
  }
  function finish(step: 'done' | 'skipped') {
    return run(async () => {
      await updateJobs([jobId], latest => withResumeStep(withApplyStarted(latest), step));
      onBack();
    });
  }
  function copy() {
    return run(async () => {
      if (!mayCopy || !tailoring) return;
      await navigator.clipboard.writeText(decidedResumeText(text, { ...job, tailoring: { ...tailoring, changes: list } }));
      setNotice('已复制改好的全文。');
    });
  }

  const languagePicker = <label className="tailor-language">这次使用<select aria-label="这次使用的简历" value={lang} onChange={event => setPreferredLang(event.target.value as Lang)}>
    <option value="zh">中文简历</option><option value="en">英文简历</option>
  </select></label>;
  return <main className="tailor-page">
    <button type="button" className="link back-link" onClick={onBack}>‹ 我的投递</button>
    <header className="tailor-head">
      <div><p className="role-line"><strong>{job.company || '公司名待填写'}</strong>　{job.role || '岗位名待填写'}</p><h1>改简历</h1>
        <p className="mg-lead">{tailoring ? `有 ${list.length} 处改动可以看。每一条用不用，你来定。` : '还没有为这个岗位生成改动清单。下面是你导入的简历原样。'}</p></div>
      {tailoring && <div className="tailor-actions">
        <div className="tailor-counts" aria-label="改动决定统计">
          <span><b>{counts.accepted}</b> 采用</span><span><b>{counts.rejected}</b> 不采用</span><span><b>{counts.undecided}</b> 没决定</span>
        </div>
        <div className="btns"><button type="button" className="link" disabled={busy} onClick={() => finish('skipped')}>跳过，不改简历</button>
          <button type="button" className="secondary" disabled={busy || !mayCopy} onClick={copy}>复制改好的全文</button><button type="button" disabled={busy} onClick={() => finish('done')}>改完了</button>
        </div>
        {blocked > 0 && <p className="caption">有 {blocked} 句被拦下还没处理，处理完才能复制全文。</p>}
      </div>}
    </header>
    {lowScore !== null && !tailoring && <p className="paper note">{lowExperienceMessage(lowScore)}</p>}
    {stale && <div className="paper note tailor-stale" role="status"><p>简历已更新，改动清单是按旧简历写的。对不上原文的 {tailoring.changes.length - list.length} 条已从这页移除。</p>
      <button type="button" className="secondary" disabled={busy} onClick={() => generate(resumeLang)}>{busy ? '正在生成…' : '重新生成清单'}</button></div>}
    {notice && <p role="status" className="note">{notice}</p>}
    {error && <p role="alert" className="error note">{error}</p>}
    <div className="tailor-layout">
      <article className="paper resume-sheet revision-sheet" aria-label="简历原文与修订">
        {resume ? <>
          {renderLines(changeMap.lines.filter(line => line.place.kind === 'top'))}
          <ResumeSections entries={entries} renderHeading={section => {
            const lines = changeMap.lines.filter(line => line.place.kind === 'heading' && line.place.section === section);
            return lines.length ? <span className="revision-heading">{lines.map(line => <span key={line.start}>{renderLineContent(line)}</span>)}</span> : headings[section] ?? null;
          }} renderEntry={entry => <>
            <div className="revision-entry">
              <ResumeEntryContent entry={entry} renderField={field => <ResumeFieldContent field={field} spots={byField.get(field.id)} renderChange={renderMark} />} />
            </div>
            {renderLines(changeMap.lines.filter(({ place }) =>
              place.kind === 'after' && place.section === entry.section && (place.index === entry.index || entry.section === 'award'),
            ))}
          </>} />
          {!entries.length && <div><p>还没有拆出简历字段。可以到「简历」页重新拆字段。</p><details><summary>查看简历原文</summary><pre>{text}</pre></details></div>}
        </> : <p>{new MissingResumeError(resumeLang).message}</p>}
      </article>
      <aside className="revision-rail" aria-label="改动详情" ref={rail}>
        {!tailoring ? <section className="paper revision-card"><h2>还没有改动清单</h2><p>按这个岗位挑出值得改的地方。原句照抄简历，改后句也要能在你的资料里找到出处。</p>
          {languagePicker}<div className="btns"><button type="button" disabled={busy} onClick={() => generate()}>{busy ? '正在生成…' : '生成改动清单'}</button>
          <button type="button" className="link" disabled={busy} onClick={() => finish('skipped')}>跳过，不改简历</button></div>
        </section> : selected ? <RevisionDecision key={`${tailoring.createdAt}:${selected.id}`} job={job} change={selected} index={position} count={list.length} busy={busy}
          location={changeLocationLabel(profile, resumeLang, changeMap, selected.id)}
          sourceNames={sourceNames}
          onPrevious={position > 0 ? () => select(list[position - 1]!, true) : undefined}
          onNext={position + 1 < list.length ? () => select(list[position + 1]!, true) : undefined}
          onDecision={(decision, userText) => decide(selected, decision, userText)}
          onAllow={() => changeLatest(selected, (latest, current) => ({
            ...latest, confirmedFindings: [...new Set([...latest.confirmedFindings, ...unresolvedFindings(latest, current.after ? [current.after.id] : []).map(findingKey)])],
          }))}
        /> : <section className="paper revision-card"><h2>{stale ? '没有对得上的改动' : '没有需要改的地方'}</h2></section>}
        {list.length > 0 && <ol className="revision-list" aria-label="全部改动">{list.map((change, index) => {
          const decision = changeDecision(job, change);
          const blocked = changeNeedsAction(job, change);
          return <li key={change.id}><button type="button" className="link" aria-current={selected?.id === change.id ? 'true' : undefined} onClick={() => select(change, true)}>
            <span className="revision-number" data-blocked={blocked}>{index + 1}</span><span>{withoutBullet(change.before)}</span>
            <small>{blocked ? '被拦下' : decision ? CHANGE_DECISION_LABELS[decision] : '没决定'}</small>
          </button></li>;
        })}</ol>}
        {tailoring && <details className="regenerate"><summary>重新生成或换一种语言</summary>{languagePicker}<button type="button" className="secondary" disabled={busy} onClick={() => generate()}>重新生成</button></details>}
      </aside>
    </div>
  </main>;
}

function RevisionDecision({ job, change, index, count, location, sourceNames, busy, onPrevious, onNext, onDecision, onAllow }: {
  job: Job; change: TailoringChange; index: number; count: number; location: string | null; busy: boolean;
  sourceNames: ReadonlyMap<string, string>;
  onPrevious?: () => void; onNext?: () => void; onDecision: (decision: ChangeDecision, userText?: string) => Promise<void>; onAllow: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const decision = changeDecision(job, change);
  const findings = change.after ? unresolvedFindings(job, [change.after.id]) : [];
  const blocked = changeNeedsAction(job, change);
  return <section className="paper revision-card">
    <header><h2>第 {index + 1} 条 <small>共 {count} 条</small></h2><div className="btns"><button className="sm secondary" aria-label="上一条改动" disabled={!onPrevious} onClick={onPrevious}>‹</button><button className="sm secondary" aria-label="下一条改动" disabled={!onNext} onClick={onNext}>›</button></div></header>
    {location && <p className="revision-location">{location}</p>}<p>{change.reason}</p>
    {change.after?.kind === 'general' && <p className="caption">通用知识</p>}
    {change.after?.kind === 'company' && <p className="caption">关于公司（引用岗位描述）</p>}
    {change.after?.citations.length ? <div className="revision-sources">{change.after.citations.map((citation, citationIndex) =>
      <p key={citationIndex}>出处：{sourceNames.get(citation.sourceId) ?? '未找到原文'}「{citation.quote}」</p>,
    )}</div> : !change.after ? <p className="revision-sources">出处：简历原文「{change.before}」</p>
      : change.after.kind !== 'general' && <p className="caption">这句没有提供出处。</p>}
    {blocked && <div className="note error"><strong>这句被拦下了</strong>{findings.map(finding => <p key={findingKey(finding)}>第 {finding.layer} 层：{finding.reason}</p>)}
      <button type="button" className="secondary sm" disabled={busy} onClick={onAllow}>确认放行</button>
    </div>}
    {decision === 'edit' && <p className="caption">你改过，以你为准。</p>}
    <div className="btns">
      <button type="button" className="secondary" aria-pressed={decision === 'accept'} disabled={busy || (decision !== 'accept' && !canAccept(job, change))} onClick={() => onDecision('accept')}>采用</button>
      <button type="button" className="secondary" aria-pressed={decision === 'reject'} disabled={busy} onClick={() => onDecision('reject')}>不采用</button>
      <button type="button" className="secondary" aria-pressed={decision === 'edit'} disabled={busy} onClick={() => decision === 'edit' ? onDecision('edit') : setDraft(change.userText ?? change.after?.text ?? change.before)}>自己改</button>
    </div>
    {draft !== null && <div className="revision-edit"><label>改后的文字<textarea value={draft} onChange={event => setDraft(event.target.value)} /></label><div className="btns">
      <button type="button" disabled={busy} onClick={async () => { await onDecision('edit', draft); setDraft(null); }}>保存手改</button><button type="button" className="link" onClick={() => setDraft(null)}>取消</button>
    </div></div>}
  </section>;
}
