import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  MissingResumeError, STORAGE_KEYS, canAccept, canCopyDecidedText, CHANGE_DECISION_LABELS, changeDecision, changeNeedsAction,
  changeLocationLabel, decidedResumeText, decisionCounts, findingKey, managerHash, mapChangesToFields, setChangeDecision, sourceId, tailoringStale, unresolvedFindings,
  visibleChanges, withoutBullet, withTailoring, type ChangeDecision, type CheckFinding, type CompanyPack, type EngineApi,
  type EngineOptions, type Lang, type Profile,
} from '../../contracts';
import { readProfile, readSettings } from '../../storage';
import { ChangedText, HighlightText } from './ChangedText';
import './tailoring.css';

export interface TailoringHandle { generate(): Promise<void> }
interface Props {
  pack: CompanyPack; onSave: (update: (pack: CompanyPack) => CompanyPack) => Promise<void>; engineFactory: (options: EngineOptions) => EngineApi;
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
  if (id.startsWith('jd:')) return '岗位描述'; if (id.startsWith('thought:')) return '我的想法';
  return '个人资料';
}
export const TailoringPanel = forwardRef<TailoringHandle, Props>(function TailoringPanel({ pack, onSave, engineFactory, lang, onLanguageChange, index, onIndexChange, onVisibleCount, onBusyChange }, ref) {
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
    if (!p.resumes[lang]) throw new MissingResumeError(lang);
    if (!settings.apiKey) throw new Error('请先在管理页填写 API key。');
    const result = await engineFactory({ apiKey: settings.apiKey }).buildTailoring({ jd: pack.jd, profile: p, lang });
    await onSave(current => withTailoring(current, result)); onIndexChange(0); setShowLanguage(false);
    if (result.dropped > 0) setNotice(`有 ${result.dropped} 条对不上原文，已丢掉`);
  }); }
  useImperativeHandle(ref, () => ({ generate }));
  const tailoring = pack.tailoring;
  const resume = tailoring && profile?.resumes[tailoring.lang];
  const stale = !!tailoring && tailoringStale(tailoring, resume);
  const changes = tailoring && resume ? visibleChanges(tailoring, resume.text) : [];
  const length = changes.length; const at = Math.min(index, length);
  useEffect(() => {
    if (profile && index > length) onIndexChange(length);
    if (profile) onVisibleCount?.(length);
  }, [index, length, onIndexChange, onVisibleCount, profile]);
  const change = changes[at]; const blockedCount = changes.filter(item => changeNeedsAction(pack, item)).length;
  const location = change && profile && tailoring
    ? changeLocationLabel(profile, tailoring.lang, mapChangesToFields(profile, tailoring.lang, [change]), change.id)
    : null;
  const decision = change ? changeDecision(pack, change) : null;
  const counts = decisionCounts(pack, resume?.text ?? '');
  const canCopyFull = !!resume && canCopyDecidedText(pack, resume.text);
  const fullText = resume && tailoring ? decidedResumeText(resume.text, { ...pack, tailoring: { ...tailoring, changes } }) : '';
  const missing = profile && !profile.resumes[lang] ? new MissingResumeError(lang).message : '';
  const findings = change?.after && decision !== 'edit' ? unresolvedFindings(pack, [change.after.id]) : [];
  const isDelete = change?.after === null && decision !== 'edit';
  const proposed = decision === 'edit' ? change?.userText ?? '' : change?.after?.text ?? '';
  async function copy(text: string) { await run(async () => { await navigator.clipboard.writeText(text); setNotice('已复制。'); }); }
  function requireCurrentChange(current: CompanyPack) {
    const active = current.tailoring?.changes.find(item => item.id === change?.id);
    if (!active || current.tailoring?.createdAt !== tailoring?.createdAt) throw new Error('改动清单已更新，请重新选择这条改动。');
    return active;
  }
  function decide(choice: ChangeDecision, userText?: string) {
    return run(() => onSave(current => {
      const active = requireCurrentChange(current);
      const next = choice === changeDecision(current, active) ? null : choice;
      if (next === 'accept' && !canAccept(current, active)) throw new Error('请先处理这条改动的检查结果。');
      return setChangeDecision(current, active.id, next, userText);
    }));
  }
  async function confirm(finding: CheckFinding) {
    await run(() => onSave(current => {
      requireCurrentChange(current);
      return { ...current, confirmedFindings: [...new Set([...current.confirmedFindings, findingKey(finding)])] };
    }));
  }
  function openManager() {
    void run(async () => {
      await browser.tabs.create({ url: browser.runtime.getURL('/manager.html') + managerHash({ page: 'tailor', packId: pack.id }) });
    });
  }
  const picker = <label className="inline">这次用的简历<select value={lang} onChange={e => { setError(''); setNotice(''); onLanguageChange(e.target.value as Lang); }}><option value="zh">中文简历</option><option value="en">英文简历</option></select></label>;
  return <section className="tailoring-panel" aria-label="改简历"><fieldset disabled={busy}>
    {!tailoring ? <section className="paper step-paper"><h2>先改简历</h2><p>按岗位描述挑 3 到 10 句值得改的地方。原句照抄你的简历，改后句要能在你的资料里找到依据。</p>{picker}</section> : <>
      {stale && <div role="status" className="note warn"><p>简历已更新，改动清单可能对不上。这里只保留还找得到的原句。</p><button className="link" onClick={() => void generate()}>重新生成清单</button></div>}
      <div className="pager"><h2>{change ? <>改动 <span className="num">{at + 1}</span><small> / {length}</small></> : '改好后的完整文本'}</h2><button className="ghost sm sq" aria-label="上一条" disabled={at === 0} onClick={() => onIndexChange(at - 1)}>‹</button><button className="ghost sm sq" aria-label="下一条" disabled={at === length} onClick={() => onIndexChange(at + 1)}>›</button></div>
      <nav className="dots" aria-label="改动卡片">{[...changes, null].map((item, position) => <button key={item?.id ?? 'full'} aria-label={item ? `第 ${position + 1} 条改动` : '完整文本'} title={item ? withoutBullet(item.before) : undefined} aria-current={position === at ? 'true' : undefined} className={`${position === at ? 'on' : ''}${item && changeNeedsAction(pack, item) ? ' red' : ''}${!item ? ' last' : ''}`} onClick={() => onIndexChange(position)}>{item ? `${position + 1}${changeNeedsAction(pack, item) ? '!' : ''}` : '全文'}</button>)}</nav>
      {change && blockedCount > 0 && <p className="error">有 {blockedCount} 句被拦下，点上面红色的那一格去处理</p>}
      {profile && !resume && <p className="error">{new MissingResumeError(tailoring.lang).message}</p>}
      {profile && !length && resume && <p>{stale ? '当前简历里找不到这些原句。' : '没有需要改的地方'}</p>}
      {change ? <article className={`paper change${findings.length ? ' blocked' : ''}`} key={change.id}>
        {location && <p className="change-location">{location}</p>}
        {decision && <span className="tag">{CHANGE_DECISION_LABELS[decision]}</span>}
        {findings.length > 0 && <span className="tag red">被拦下</span>}{decision === 'edit' && <span className="tag">你改过，以你为准</span>}
        {decision !== 'edit' && !findings.length && change.after && pack.findings.some(f => f.sentenceId === change.after!.id) && <span className="tag">你已确认放行</span>}
        {change.after?.kind === 'general' && <span className="tag">通用知识</span>}{change.after?.kind === 'company' && <span className="tag">关于公司（引用岗位描述）</span>}
        <p className="before"><del>{withoutBullet(change.before)}</del></p>
        <p className="after">{isDelete ? '建议删掉这一句' : <ChangedText before={withoutBullet(change.before)} text={withoutBullet(proposed)} />}</p>
        {findings.map(finding => <div className="note bad" key={findingKey(finding)}><p><b>没通过第 {finding.layer} 层检查。</b>{finding.reason}</p><p>这句话属实就确认放行；否则可以不采用或自己改。</p><button onClick={() => void confirm(finding)}>确认放行</button></div>)}
        <p className="lbl">为什么这样改</p><p className="reason">{change.reason}</p>
        <details className="sources" key={`sources:${change.id}`}><summary>出处 {change.after?.citations.length ?? 1} 条</summary>{(change.after?.citations ?? [{ sourceId: sourceId.resume(tailoring.lang), quote: change.before }]).map((citation, i) => <p key={i}><b>{sourceLabel(citation.sourceId)}</b>「{citation.quote}」</p>)}</details>
        <div className="btns">
          <button className="ghost sm" disabled={decision !== 'accept' && !canAccept(pack, change)} aria-pressed={decision === 'accept'} onClick={() => void decide('accept')}>采用</button>
          <button className="ghost sm" aria-pressed={decision === 'reject'} onClick={() => void decide('reject')}>不采用</button>
          <ManualEdit text={change.userText ?? (change.after?.text || change.before)} selected={decision === 'edit'} onUndo={() => void decide('edit')} onSave={userText => decide('edit', userText)} />
          {!isDelete && <button className="link" disabled={decision !== 'edit' && !canAccept(pack, change)} onClick={() => void copy(proposed)}>复制改后句</button>}
        </div>
      </article> : <div className="full">
        <div className="full-top"><p>采用 {counts.accepted} 条，不采用 {counts.rejected} 条，{counts.undecided} 条没决定。</p><button className="ghost sm" disabled={!canCopyFull} onClick={() => { if (canCopyFull) void copy(fullText); }}>复制完整文本</button></div>
        {blockedCount > 0 && <p className="error">还有 {blockedCount} 句被拦下没处理，处理完才能复制完整文本。</p>}
        {resume && <pre className="paper" data-testid="tailored-text"><HighlightText text={fullText} /></pre>}
      </div>}
      <div className="regenerate"><button className="link" onClick={() => setShowLanguage(!showLanguage)}>换一种语言重新生成</button>{showLanguage && <>{picker}<button onClick={() => void generate()}>重新生成改动清单</button></>}</div>
    </>}
    <button type="button" className="manager-link" onClick={openManager}><span><strong>到管理页对照着改</strong><small>整份简历摊开，看每条改在哪一句</small></span><span aria-hidden="true">↗</span></button>
    {missing && <p role="alert" className="error">{missing}</p>}
    </fieldset><div aria-live="polite">{busy && <p role="status">正在处理…</p>}{error && <p role="alert" className="error">{error}</p>}{notice && <p role="status">{notice}</p>}</div>
  </section>;
});
