import { Fragment, useEffect, useRef, useState } from 'react';
import {
  CHANGE_DECISION_LABELS, changeDecision, changeLocationLabel, changeHasBlank, decidedChangeText, decidedResumeText,
  decisionCounts, fieldSegments, isMatchV2, lowExperienceMessage, lowExperienceScore, mapChangesToFields, MissingResumeError, PLACEHOLDER_PATTERN, citationSources, notRecognized, hasResume, tailoringBase, sectionHeadings,
  setChangeDecision, tailoringStale, visibleChanges, withApplyStarted, withResumeStep, withoutBullet,
  type ChangeDecision, type ChangeLine, type ChangeSpot, type Job, type Lang, type ManagerRoute, type Profile, type Source, type SourceKind, type TailoringChange,
} from '../../contracts';
import { foundCitations } from '../../honesty';
import { ResumeEntryContent, ResumeFieldContent, ResumeSections, resumeEntries } from './ResumePaper';
import { updateJobs } from '../../storage';
import { Dialog } from '../../ui/Dialog';
import { companyName, roleName } from './JobDetail';
import { JobResumeTile } from './JobResumeTile';
import { Problem } from './problem';
import type { Tailoring } from './useTailoring';
import './tailor.css';

interface Props {
  job: Job;
  profile: Profile;
  tailoring: Tailoring;
  navigate: (route: ManagerRoute) => void;
  notify: (text: string) => void;
}

const SOURCE_NAMES: Record<SourceKind, string> = {
  resume: '简历', profile_field: '个人资料', profile_thought: '开放题',
  deep_notes: '深度履历', jd: '岗位描述', interview_note: '面经',
};

export function TailorPage({ job, profile, tailoring: generator, navigate, notify }: Props) {
  const [preferredLang, setPreferredLang] = useState<Lang>();
  const [activeId, setActiveId] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [redo, setRedo] = useState(false);
  const marks = useRef(new Map<string, HTMLSpanElement>());
  const rail = useRef<HTMLElement>(null);
  const tailoring = job.tailoring;
  const generating = generator.working.includes(job.id);
  const result = generator.results[job.id];
  // 上次选了一种语言、没生成成功：离开再回来，重试还用那一种
  const lang = preferredLang ?? (result?.error ? result.args?.[0] : undefined) ?? tailoring?.lang ?? job.lang;
  const resumeLang = tailoring?.lang ?? lang;
  const resume = profile.resumes[resumeLang];
  const ready = hasResume(profile, resumeLang);
  const base = tailoringBase(profile, resumeLang, tailoring);
  const text = base.text;
  const list = tailoring ? visibleChanges(tailoring, text) : [];
  const selected = list.find(change => change.id === activeId) ?? list[0];
  const position = selected ? list.indexOf(selected) : 0;
  const stale = tailoring && (tailoringStale(tailoring, resume) || list.length < tailoring.changes.length);
  const counts = decisionCounts(job, text);
  const blankCount = list.filter(change => changeHasBlank(job, change)).length;
  const lowScore = isMatchV2(job.match) ? lowExperienceScore(job.match) : null;
  const jobId = job.id;
  const back = () => navigate({ page: 'job', jobId });
  const entries = resumeEntries(profile, resumeLang);
  const changeMap = mapChangesToFields(base.profile, resumeLang, list);
  /** 分段标题：新的改动清单用条目拼出来的统一标题；以前照原文生成的清单，用原文里写的标题 */
  const headings = sectionHeadings(base.profile, resumeLang);
  const byField = new Map<string, ChangeSpot[]>();
  for (const spot of Object.values(changeMap.spots)) {
    const fieldSpots = byField.get(spot.fieldId) ?? [];
    fieldSpots.push(spot);
    byField.set(spot.fieldId, fieldSpots);
  }
  const changeIndex = new Map(list.map((change, index) => [change.id, index]));
  const sources = citationSources(profile);
  for (const source of [job.jd, ...job.interviewNotes]) sources.set(source.id, source);

  useEffect(() => {
    void updateJobs([jobId], withApplyStarted).catch(() => setError('投递进度保存失败，请重新打开此页面。'));
  }, [jobId]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError('');
    try { await work(); return true; }
    catch (problem) { setError(problem instanceof Error ? problem.message : '操作失败，请重试。'); return false; }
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
    return <span role="button" tabIndex={0} className="revision-mark" data-state={decision ?? 'pending'}
      aria-pressed={selected?.id === id} aria-label={`查看第 ${index + 1} 条建议`}
      ref={mark => { if (mark) marks.current.set(id, mark); else marks.current.delete(id); }}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
        if (event.key === 'Enter' && !event.repeat) event.currentTarget.click();
      }}
      onKeyUp={event => { if (event.key === ' ') event.currentTarget.click(); }}
      onClick={() => {
        select(change);
        if (window.matchMedia('(max-width: 1000px)').matches) rail.current?.scrollIntoView?.({ block: 'start' });
      }}>
      <span className="revision-number">{index + 1}</span>
      {decision === 'reject' ? original : <><del>{original}</del>{decision === 'edit' ? <ins>{withoutBullet(decidedChangeText(job, change))}</ins>
        : change.after ? <ins>{withoutBullet(change.after.text)}</ins> : <span className="revision-cut">{decision ? '已删除' : '建议删除'}</span>}</>}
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
    setRedo(false); setError('');
    void generator.generate(job, targetLang).then(made => { if (made) { setPreferredLang(undefined); setActiveId(undefined); } });
  }
  function changeLatest(change: TailoringChange, update: (latest: Job, current: TailoringChange) => Job) {
    return run(() => updateJobs([jobId], latest => {
      const current = latest.tailoring?.changes.find(item => item.id === change.id && item.before === change.before);
      if (!current || latest.tailoring?.createdAt !== tailoring?.createdAt) throw new Error('修改建议已更新，请重新选择。');
      return update(latest, current);
    }));
  }
  function decide(change: TailoringChange, decision: ChangeDecision, userText?: string) {
    return changeLatest(change, (latest, current) => {
      const next = userText === undefined && changeDecision(latest, current) === decision ? null : decision;
      return setChangeDecision(latest, current.id, next, userText);
    });
  }
  function finish(step: 'done' | 'skipped') {
    return run(async () => {
      await updateJobs([jobId], latest => withResumeStep(withApplyStarted(latest), step));
      back();
    });
  }
  function copy() {
    return run(async () => {
      if (!ready || !tailoring) return;
      await navigator.clipboard.writeText(decidedResumeText(text, { ...job, tailoring: { ...tailoring, changes: list } }));
      notify('已复制改后全文');
    });
  }

  const languagePicker = <label className="fd"><span>使用的简历</span><select aria-label="使用的简历" value={lang} onChange={event => setPreferredLang(event.target.value as Lang)}>
    <option value="zh">中文简历</option><option value="en">英文简历</option>
  </select></label>;
  const waiting = generating && <><p className="sub" role="status">正在生成修改建议，可切换到其他页面。</p><div className="pbar run" aria-hidden="true"><i /></div></>;
  const problem = result?.error && <Problem text={result.error} navigate={navigate} />;
  return <section className="tailor" aria-label="改简历">
    <button type="button" className="lnk back" onClick={back}>‹ 返回岗位</button>
    <header className="top"><h1>改简历</h1><span className="sub">{companyName(job)}，{roleName(job)}{tailoring && `，共 ${list.length} 处修改建议`}</span>
      {tailoring && <div className="rt"><span className="sub counts">采用 {counts.accepted}，不采用 {counts.rejected}，未决定 {counts.undecided}</span>
        <button type="button" className="btn big2" disabled={busy || !ready} onClick={copy}>复制改后全文</button><button type="button" className="btn pri big2" disabled={busy} onClick={() => finish('done')}>完成修改</button></div>}
    </header>
    {error && <p role="alert" className="fail tipline">{error}</p>}
    {lowScore !== null && !tailoring && <p className="warn tipline">{lowExperienceMessage(lowScore)}</p>}
    {blankCount > 0 && <p className="warn tipline">有 {blankCount} 条修改建议含有【填：…】，提交前请补充或删除。</p>}
    {!!result?.dropped && <p className="sub tipline" role="status">有 {result.dropped} 条与原文不符，已移除。</p>}
    {stale && <div className="tile note stale" role="status"><p>简历已更新，{tailoring.changes.length - list.length} 条与原文不符的建议已隐藏。</p>
      <button type="button" className="btn" disabled={generating} onClick={() => counts.accepted + counts.rejected ? setRedo(true) : generate(resumeLang)}>{generating ? '正在生成…' : '重新生成'}</button></div>}
    <div className="grid">
      <article className="cv resume-sheet revision-sheet" aria-label="简历原文与修订">
        {ready ? <>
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
          {notRecognized(profile, resumeLang) && <div><p>尚未识别简历，请到「我的资料」重新识别。</p><details><summary>查看简历原文</summary><pre className="raw">{text}</pre></details></div>}
        </> : <Problem text={new MissingResumeError(resumeLang).message} navigate={navigate} />}
      </article>
      <aside className="side" aria-label="改动详情" ref={rail}>
        {!tailoring ? <section className="tile card"><h3>生成修改建议</h3><p className="sub">根据岗位描述逐条给出修改建议，内容均来自你的资料。</p>
          {languagePicker}{problem}{waiting}
          <div className="acts"><button type="button" className="btn pri big2" disabled={generating} onClick={() => generate()}>{generating ? '正在生成…' : problem ? '重试' : '生成修改建议'}</button>
            <button type="button" className="lnk" disabled={busy} onClick={() => finish('skipped')}>跳过此步</button></div>
        </section> : <>
          {(problem || waiting) && <section className="tile">{problem}{waiting}{problem && <div className="acts"><button type="button" className="btn" disabled={generating} onClick={() => generate()}>重试</button></div>}</section>}
          {selected ? <RevisionDecision key={`${tailoring.createdAt}:${selected.id}`} job={job} change={selected} index={position} count={list.length} busy={busy || generating}
            location={changeLocationLabel(base.profile, resumeLang, changeMap, selected.id)}
            sources={sources}
            onPrevious={position > 0 ? () => select(list[position - 1]!, true) : undefined}
            onNext={position + 1 < list.length ? () => select(list[position + 1]!, true) : undefined}
            onDecision={(decision, userText) => decide(selected, decision, userText)}
          /> : <section className="tile card"><h3>{stale ? '修改建议需重新生成' : '暂无修改建议'}</h3><p className="sub">{stale ? '原有建议与当前简历不符。' : '可直接使用当前简历，或重新生成。'}</p></section>}
          <section className="tile" aria-label="全部修改">{list.length > 0 && <><h3>全部修改</h3>
            <ol className="li">{list.map((change, index) => {
              const decision = changeDecision(job, change);
              return <li key={change.id}><button type="button" aria-current={selected?.id === change.id ? 'true' : undefined} onClick={() => select(change, true)}>
                <span>{index + 1}.</span><span>{withoutBullet(change.before)}</span><small>{decision ? CHANGE_DECISION_LABELS[decision] : '未决定'}</small>
              </button></li>;
            })}</ol></>}
            <div className="acts more"><button type="button" className="lnk" disabled={generating} onClick={() => setRedo(true)}>重新生成或换一种语言</button><button type="button" className="lnk" disabled={busy} onClick={() => finish('skipped')}>跳过此步</button></div></section>
        </>}
        <JobResumeTile job={job} profile={profile} lang={resumeLang} />
      </aside>
    </div>
    {redo && <Dialog title="重新生成修改建议" onClose={() => { setRedo(false); setPreferredLang(undefined); }}>{languagePicker}
      {counts.accepted + counts.rejected > 0 && <p className="sub">生成后将替换现有建议，已做的 {counts.accepted + counts.rejected} 条决定不保留。</p>}
      <div className="acts"><button type="button" className="btn big2" onClick={() => { setRedo(false); setPreferredLang(undefined); }}>取消</button><button type="button" className="btn pri big2" onClick={() => generate()}>重新生成</button></div></Dialog>}
  </section>;
}

function RevisionDecision({ job, change, index, count, location, sources, busy, onPrevious, onNext, onDecision }: {
  job: Job; change: TailoringChange; index: number; count: number; location: string | null; busy: boolean;
  sources: ReadonlyMap<string, Source>;
  onPrevious?: () => void; onNext?: () => void; /** 存好了返回 true */ onDecision: (decision: ChangeDecision, userText?: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const decision = changeDecision(job, change);
  const hasBlank = !!(decision === 'edit' ? change.userText : change.after?.text)?.match(PLACEHOLDER_PATTERN);
  const citations = foundCitations(change.after?.citations ?? [], sources).map(({ source, quote }) => ({ name: SOURCE_NAMES[source.kind], quote }));
  const original = withoutBullet(change.before);
  const next = decision === 'edit' ? withoutBullet(decidedChangeText(job, change)) : change.after ? withoutBullet(change.after.text) : null;
  return <section className="tile card" aria-label="当前改动">
    <h3>第 {index + 1} 条<span className="sub">共 {count} 条</span><span className="pg"><button type="button" aria-label="上一条建议" disabled={!onPrevious} onClick={onPrevious}>‹</button><button type="button" aria-label="下一条建议" disabled={!onNext} onClick={onNext}>›</button></span></h3>
    {location && <p className="sub location">{location}</p>}
    <div className="cmp"><del>{original}</del>{next ?? <span className="warn">建议删除</span>}</div>
    {decision === 'edit' && <p className="sub">已手动修改</p>}
    {hasBlank && <p className="warn">【填：…】需自行补充，提交前请补充或删除。</p>}
    <h4>修改理由</h4><p>{change.reason}</p>
    <h4>出处</h4><div className="sources">{citations.length ? citations.map((citation, at) => <p key={at}>{citation.name}「{withoutBullet(citation.quote)}」</p>)
      : !change.after ? <p>简历「{original}」</p>
      : change.after.kind === 'general' ? <p>通用知识</p> : <p className="warn">未找到出处，使用前请核对。</p>}
      {change.after?.kind === 'company' && <p className="sub">关于公司的内容，引用自岗位描述</p>}</div>
    {decision !== 'reject' && !!change.suggestions?.length && <><h4>可自行补充</h4><ul className="suggestions">{change.suggestions.map(line => <li key={line}>{line}</li>)}</ul></>}
    {draft !== null ? <><label className="fd"><span>修改后的文字</span><textarea aria-label="修改后的文字" autoFocus rows={4} value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <div className="acts"><button type="button" className="btn pri big2" disabled={busy} onClick={async () => { if (await onDecision('edit', draft)) setDraft(null); }}>保存修改</button><button type="button" className="btn big2" onClick={() => setDraft(null)}>取消</button></div></>
      : <div className="acts">{([['accept', '采用'], ['reject', '不采用']] as const).map(([key, label]) => <button type="button" key={key} className={`btn big2${decision === key ? ' pri' : ''}`} aria-pressed={decision === key} disabled={busy} onClick={() => void onDecision(key)}>{label}</button>)}
        <button type="button" className={`btn big2${decision === 'edit' ? ' pri' : ''}`} aria-pressed={decision === 'edit'} disabled={busy} onClick={() => decision === 'edit' ? void onDecision('edit') : setDraft(change.userText ?? change.after?.text ?? change.before)}>手动修改</button></div>}
  </section>;
}
