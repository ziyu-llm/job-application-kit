import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  MissingResumeError, PLACEHOLDER_PATTERN, STORAGE_KEYS, CHANGE_DECISION_LABELS, changeDecision, changeHasBlank,
  changeLocationLabel, decidedResumeText, decisionCounts, managerHash, mapChangesToFields, citationSources, hasResume, tailoringBase, setChangeDecision, sourceId, tailoringStale,
  visibleChanges, withoutBullet, withTailoring, type ChangeDecision, type Job, type EngineApi,
  type EngineOptions, type Lang, type Profile,
} from '../../contracts';
import { foundCitations } from '../../honesty';
import { readProfile, readSettings } from '../../storage';
import { ChangedText, HighlightText } from './ChangedText';
import './tailoring.css';

export interface TailoringHandle { generate(): Promise<void> }
interface Props {
  job: Job; onSave: (update: (job: Job) => Job) => Promise<void>; engineFactory: (options: EngineOptions) => EngineApi;
  lang: Lang; onLanguageChange: (lang: Lang) => void; index: number; onIndexChange: (index: number) => void;
  onBusyChange: (busy: boolean) => void;
  onVisibleCount?: (count: number) => void;
}
function ManualEdit({ text, selected, onUndo, onSave }: { text: string; selected: boolean; onUndo: () => void; onSave: (value: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string>();
  if (draft === undefined) return <button className="ghost sm" aria-pressed={selected} onClick={() => selected ? onUndo() : setDraft(text)}>自己改</button>;
  return <div className="manual-edit"><label>自己改的文字<textarea value={draft} onChange={event => setDraft(event.target.value)} /></label><div className="btns"><button onClick={() => void onSave(draft).then(saved => { if (saved) setDraft(undefined); })}>保存自己改的文字</button><button className="ghost sm" onClick={() => setDraft(undefined)}>取消</button></div></div>;
}
function sourceLabel(id: string) {
  if (id === 'resume:zh') return '中文简历'; if (id === 'resume:en') return '英文简历';
  if (id.startsWith('jd:')) return '岗位描述'; if (id.startsWith('thought:')) return '开放题';
  return '个人资料';
}
export const TailoringPanel = forwardRef<TailoringHandle, Props>(function TailoringPanel({ job, onSave, engineFactory, lang, onLanguageChange, index, onIndexChange, onVisibleCount, onBusyChange }, ref) {
  const [profile, setProfile] = useState<Profile>();
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [showLanguage, setShowLanguage] = useState(false);
  useEffect(() => {
    let active = true; let version = 0;
    const load = () => { const request = ++version; void readProfile().then(p => { if (active && request === version) setProfile(p); }).catch(() => { if (active) setError('个人资料读取失败，请重新打开这个岗位。'); }); };
    const listener = (changes: Record<string, unknown>, area: string) => { if (area === 'local' && STORAGE_KEYS.profile.slice('local:'.length) in changes) load(); };
    browser.storage.onChanged.addListener(listener); load();
    return () => { active = false; browser.storage.onChanged.removeListener(listener); };
  }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true); onBusyChange(true); setError(''); setNotice('');
    try { await work(); return true; } catch (e) { setError(e instanceof Error ? e.message : '操作失败，请重试。'); return false; } finally { setBusy(false); onBusyChange(false); }
  }
  async function generate() { await run(async () => {
    const [p, settings] = await Promise.all([readProfile(), readSettings()]); setProfile(p);
    if (!hasResume(p, lang)) throw new MissingResumeError(lang);
    if (!settings.apiKey) throw new Error('请先在主页面填写 API key。');
    const result = await engineFactory({ apiKey: settings.apiKey }).buildTailoring({ jd: job.jd, profile: p, lang });
    await onSave(current => withTailoring(current, result)); onIndexChange(0); setShowLanguage(false);
    if (result.dropped > 0) setNotice(`有 ${result.dropped} 条与原文不符，已移除`);
  }); }
  useImperativeHandle(ref, () => ({ generate }));
  const tailoring = job.tailoring;
  const resume = tailoring && profile?.resumes[tailoring.lang];
  const base = tailoring && profile && hasResume(profile, tailoring.lang) ? tailoringBase(profile, tailoring.lang, tailoring) : undefined;
  const changes = tailoring && base ? visibleChanges(tailoring, base.text) : [];
  const stale = !!tailoring && !!base && (tailoringStale(tailoring, resume) || changes.length < tailoring.changes.length);
  const length = changes.length; const at = Math.min(index, length);
  useEffect(() => {
    if (profile && index > length) onIndexChange(length);
    if (profile) onVisibleCount?.(length);
  }, [index, length, onIndexChange, onVisibleCount, profile]);
  const change = changes[at]; const blankCount = changes.filter(item => changeHasBlank(job, item)).length;
  const location = change && base && tailoring
    ? changeLocationLabel(base.profile, tailoring.lang, mapChangesToFields(base.profile, tailoring.lang, [change]), change.id)
    : null;
  const decision = change ? changeDecision(job, change) : null;
  const counts = decisionCounts(job, base?.text ?? '');
  const fullText = base && tailoring ? decidedResumeText(base.text, { ...job, tailoring: { ...tailoring, changes } }) : '';
  const missing = profile && !hasResume(profile, lang) ? new MissingResumeError(lang).message : '';
  const citations = !change || !tailoring || !profile ? [] : change.after
    ? foundCitations(change.after.citations, citationSources(profile).set(job.jd.id, job.jd)).map(({ source, quote }) => ({ sourceId: source.id, quote }))
    : [{ sourceId: sourceId.resume(tailoring.lang), quote: change.before }];
  const isDelete = change?.after === null && decision !== 'edit';
  const proposed = decision === 'edit' ? change?.userText ?? '' : change?.after?.text ?? '';
  const hasBlank = !!proposed.match(PLACEHOLDER_PATTERN);
  async function copy(text: string) { await run(async () => { await navigator.clipboard.writeText(text); setNotice('已复制。'); }); }
  function requireCurrentChange(current: Job) {
    const active = current.tailoring?.changes.find(item => item.id === change?.id);
    if (!active || current.tailoring?.createdAt !== tailoring?.createdAt) throw new Error('改动清单已更新，请重新选择这条改动。');
    return active;
  }
  function decide(choice: ChangeDecision, userText?: string) {
    return run(() => onSave(current => {
      const active = requireCurrentChange(current);
      const next = choice === changeDecision(current, active) ? null : choice;
      return setChangeDecision(current, active.id, next, userText);
    }));
  }
  function openManager() {
    void run(async () => {
      await browser.tabs.create({ url: browser.runtime.getURL('/manager.html') + managerHash({ page: 'tailor', jobId: job.id }) });
    });
  }
  const picker = <label className="inline">这次用的简历<select value={lang} onChange={e => { setError(''); setNotice(''); onLanguageChange(e.target.value as Lang); }}><option value="zh">中文简历</option><option value="en">英文简历</option></select></label>;
  return <section className="tailoring-panel" aria-label="改简历"><fieldset disabled={busy}>
    {!tailoring ? <section className="paper step-paper"><h2>先改简历</h2><p>根据岗位描述给出修改建议，所有内容均来自你的资料。</p>{picker}</section> : <>
      {stale && <div role="status" className="note warn"><p>简历已更新，与原文不符的改动已移除。</p><button className="link" onClick={() => void generate()}>重新生成清单</button></div>}
      <div className="pager"><h2>{change ? <>改动 <span className="num">{at + 1}</span><small> / {length}</small></> : '改后全文'}</h2><button className="ghost sm sq" aria-label="上一条" disabled={at === 0} onClick={() => onIndexChange(at - 1)}>‹</button><button className="ghost sm sq" aria-label="下一条" disabled={at === length} onClick={() => onIndexChange(at + 1)}>›</button></div>
      <nav className="dots" aria-label="改动卡片">{[...changes, null].map((item, position) => <button key={item?.id ?? 'full'} aria-label={item ? `第 ${position + 1} 条改动` : '改后全文'} title={item ? withoutBullet(item.before) : undefined} aria-current={position === at ? 'true' : undefined} className={`${position === at ? 'on' : ''}${!item ? ' last' : ''}`} onClick={() => onIndexChange(position)}>{item ? position + 1 : '全文'}</button>)}</nav>
      {profile && !base && <p className="error">{new MissingResumeError(tailoring.lang).message}</p>}
      {profile && !length && base && <p>{stale ? '当前简历里找不到这些原句，请重新生成清单。' : '没有需要改的地方'}</p>}
      {change ? <article className={"paper change"} key={change.id}>
        {location && <p className="change-location">{location}</p>}
        {decision && <span className="tag">{CHANGE_DECISION_LABELS[decision]}</span>}
        {decision === 'edit' && <span className="tag">已手动修改</span>}
        {change.after?.kind === 'general' && <span className="tag">通用知识</span>}{change.after?.kind === 'company' && <span className="tag">关于公司（引用岗位描述）</span>}
        <p className="before"><del>{withoutBullet(change.before)}</del></p>
        <p className="after">{isDelete ? '建议删掉这一句' : <ChangedText before={withoutBullet(change.before)} text={withoutBullet(proposed)} />}</p>
        {hasBlank && <p className="cap">【填：…】要你自己补，交简历前记得补上或删掉。</p>}
        <p className="lbl">为什么这样改</p><p className="reason">{change.reason}</p>
        {decision !== 'reject' && !!change.suggestions?.length && <><p className="lbl">可自行补充</p><ul className="suggestions">{change.suggestions.map(line => <li key={line}>{line}</li>)}</ul></>}
        {citations.length === 0 && change.after?.kind !== 'general' && <p className="cap">这句没找到出处，用之前请核对。</p>}
        {citations.length > 0 && <details className="sources" key={`sources:${change.id}`}><summary>出处 {citations.length} 条</summary>{citations.map((citation, i) => <p key={i}><b>{sourceLabel(citation.sourceId)}</b>「{citation.quote}」</p>)}</details>}
        <div className="btns">
          <button className="ghost sm" aria-pressed={decision === 'accept'} onClick={() => void decide('accept')}>采用</button>
          <button className="ghost sm" aria-pressed={decision === 'reject'} onClick={() => void decide('reject')}>不采用</button>
          <ManualEdit text={change.userText ?? (change.after?.text || change.before)} selected={decision === 'edit'} onUndo={() => void decide('edit')} onSave={userText => decide('edit', userText)} />
          {!isDelete && <button className="link" onClick={() => void copy(proposed)}>复制这一句</button>}
        </div>
      </article> : <div className="full">
        <div className="full-top"><p>采用 {counts.accepted} 条，不采用 {counts.rejected} 条，{counts.undecided} 条未决定。</p><button className="ghost sm" disabled={!base} onClick={() => void copy(fullText)}>复制改后全文</button></div>
        {blankCount > 0 && <p className="cap">有 {blankCount} 条改动里还有【填：…】，交简历前记得补上或删掉。</p>}
        {base && <pre className="paper" data-testid="tailored-text"><HighlightText text={fullText} /></pre>}
      </div>}
      <div className="regenerate"><button className="link" onClick={() => setShowLanguage(!showLanguage)}>换一种语言重新生成</button>{showLanguage && <>{picker}<button onClick={() => void generate()}>重新生成改动清单</button></>}</div>
    </>}
    <button type="button" className="manager-link" onClick={openManager}><span><strong>在主页面对照修改</strong><small>查看每处改动在简历中的位置</small></span><span aria-hidden="true">↗</span></button>
    {missing && <p role="alert" className="error">{missing}</p>}
    </fieldset><div aria-live="polite">{busy && <p role="status">正在处理…</p>}{error && <p role="alert" className="error">{error}</p>}{notice && <p role="status">{notice}</p>}</div>
  </section>;
});
