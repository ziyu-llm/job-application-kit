import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { addInterviewNote, advanceGroup, applyUrlOf, currentPackStep, groupOf, isApplyPageUrl, isExtensionMessage, isHttpUrl, isMatchV2, langConflict, lowExperienceMessage, lowExperienceScore, managerHash, NoResumeError, NO_RESUME_MESSAGE, noteTitle, PACK_STEPS, PACK_STEP_LABELS, progressOf, removeInterviewNote, setGroup, withApplyStarted, withFormDone, withResumeStep, type CompanyPack, type EngineApi, type EngineOptions, type Lang, type PackGroup, type PackSort, type PackStep, type Source } from '../../contracts';
import { readPacks, readProfile, readSettings, writePacks, watchPacks } from '../../storage';
import { readApplyTabs, rememberApplyTab, watchApplyTabs } from '../../storage/apply-tabs';
import { findDuplicatePack } from '../../storage/packs';
import { getEngine } from '../../storage/engine-client';
import { pageConnection, type FocusedTarget, type PanelConnection } from './connection';
import { matchPack, packFromSelection } from './model';
import { SidebarMatch } from './SidebarMatch';
import { FillAssistant } from './FillAssistant';
import { TailoringPanel, type TailoringHandle } from './TailoringPanel';
import { GroupControl, JobsGroup, JobsHome } from './Jobs';
import { InterviewPanel } from './InterviewPanel';
import '../../styles/theme.css';
import './style.css';

const errorText = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试。';
export function App({ connection = pageConnection, engineFactory = getEngine }: { connection?: PanelConnection; engineFactory?: (options: EngineOptions) => EngineApi }) {
  const [focused, setFocused] = useState<FocusedTarget | null>(null);
  const [page, setPage] = useState<{ url: string; tabId?: number; lang: Lang }>({ url: '', lang: 'zh' });
  const [applyTabs, setApplyTabs] = useState<Record<string, number>>({});
  const [packs, setPacks] = useState<CompanyPack[]>();
  const [pack, setPack] = useState<CompanyPack>();
  const [group, setListGroup] = useState<PackGroup>();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<PackSort>('recent');
  const [step, setStep] = useState<PackStep>('match');
  const [language, setLanguage] = useState<Lang>('zh');
  const [filled, setFilled] = useState<Record<string, string[]>>({});
  const [tailorIndex, setTailorIndex] = useState(0);
  const [tailorCount, setTailorCount] = useState(0);
  const tailorRef = useRef<TailoringHandle>(null);
  const [gate, setGate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [childBusy, setChildBusy] = useState(false);
  const locked = busy || childBusy;
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false); const [company, setCompany] = useState(''); const [role, setRole] = useState('');
  const [linkEditing, setLinkEditing] = useState(false); const [link, setLink] = useState('');
  const currentPack = useRef(pack); currentPack.current = pack;
  const locallyDeleted = useRef(new Set<string>());
  useEffect(() => {
    let active = true; let version = 0;
    const load = () => {
      const request = ++version;
      // URL 直接从标签页拿；没有 content script 的页面也能识别已记下的投递标签页。
      void Promise.all([browser.tabs.query({ active: true, currentWindow: true }), connection.request({ type: 'GET_PAGE_LANG' }).catch(() => null)]).then(([tabs, message]) => {
        if (!active || request !== version) return;
        const langMessage = isExtensionMessage(message) && message.type === 'PAGE_LANG' ? message : null;
        setPage({ tabId: tabs[0]?.id, url: tabs[0]?.url ?? langMessage?.url ?? '', lang: langMessage?.lang.lang ?? 'zh' });
      }).catch(() => {});
    };
    load(); const unpage = connection.subscribe(load); const unfocus = connection.subscribeFocused(setFocused);
    let tabsChanged = false;
    const untabs = watchApplyTabs(tabs => { tabsChanged = true; if (active) setApplyTabs(tabs); });
    void readApplyTabs().then(tabs => { if (active && !tabsChanged) setApplyTabs(tabs); }).catch(() => {});
    return () => { active = false; unpage(); unfocus(); untabs(); };
  }, [connection]);
  useEffect(() => {
    let active = true; let changed = false;
    const unsubscribe = watchPacks(next => {
      if (!active) return; changed = true; setPacks(next);
      const current = currentPack.current; if (!current) return;
      const updated = next.find(p => p.id === current.id); currentPack.current = updated; setPack(updated);
      if (!updated) { setEditing(false); if (!locallyDeleted.current.has(current.id)) { setError(''); setNotice('这个岗位已在别处删除'); } }
    });
    void readPacks().then(next => { if (active && !changed) setPacks(next); }).catch(() => { if (active) setError('岗位读取失败，请重新打开侧边栏。'); });
    return () => { active = false; unsubscribe(); };
  }, []);
  function onForm(target: CompanyPack) { return target.stage !== 'collected' && ((page.tabId !== undefined && applyTabs[target.id] === page.tabId) || isApplyPageUrl(page.url, target)); }
  // 只在页面/关联标签页发生变化时自动切步，不干扰用户点击进度条回看其他步骤。
  useEffect(() => { const current = currentPack.current; if (current && onForm(current)) setStep('fill'); }, [page.url, page.tabId, applyTabs]);
  function openPack(next: CompanyPack) {
    currentPack.current = next; setPack(next); setTailorIndex(0); setTailorCount(next.tailoring?.changes.length ?? 0);
    setLanguage(next.tailoring?.lang ?? next.lang); setStep(onForm(next) ? 'fill' : currentPackStep(next));
    setGate(false); setEditing(false); setLinkEditing(false); setError(''); setNotice('');
  }
  async function updatePack(id: string, update: (current: CompanyPack) => CompanyPack) {
    const all = await readPacks();
    const current = all.find(item => item.id === id);
    if (!current) throw new Error('这个岗位已被删除。');
    const next = update(current);
    const updated = all.map(item => item.id === id ? next : item);
    await writePacks(updated); setPacks(updated);
    if (currentPack.current?.id === id) { currentPack.current = next; setPack(next); }
  }
  function closePack() {
    currentPack.current = undefined; setPack(undefined); setError(''); setNotice('');
  }
  async function refreshMatch(target: CompanyPack, profile: Awaited<ReturnType<typeof readProfile>>, engine: EngineApi) {
    const result = await matchPack(target, profile, engine);
    await updatePack(target.id, current => ({
      ...current, company: current.company.trim() ? current.company : result.company,
      role: current.role.trim() ? current.role : result.role, match: result.match,
    }));
  }
  async function run(work: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await work(); } catch (e) { setError(e instanceof NoResumeError ? NO_RESUME_MESSAGE : errorText(e)); } finally { setBusy(false); } }
  async function getSelection() {
    const message = await connection.request({ type: 'GET_SELECTION' });
    if (!isExtensionMessage(message) || message.type !== 'SELECTION_CAPTURED') throw new Error('网页返回的内容无法识别，请重试。');
    return message;
  }
  async function collect() {
    await run(async () => {
      const message = await getSelection();
      const draft = packFromSelection(message, message.lang.lang, crypto.randomUUID(), new Date().toISOString());
      const all = await readPacks(); const existing = findDuplicatePack(all, draft.jd);
      if (existing) { setPacks(all); openPack(existing); setNotice('这个岗位已经收过了'); return; }
      await writePacks([...all, draft]); setPacks([...all, draft]); openPack(draft);
      setStep('match');
      const [profile, settings] = await Promise.all([readProfile(), readSettings()]);
      if (!settings.apiKey) throw new Error('岗位描述已保存。请在管理页填写 API key 后，点击「生成匹配度」。');
      await refreshMatch(draft, profile, engineFactory({ apiKey: settings.apiKey }));
      setNotice('已收进来。');
    });
  }
  async function collectInterview(target: CompanyPack) {
    await run(async () => {
      const { text, url, lang } = await getSelection();
      const id = crypto.randomUUID();
      await updatePack(target.id, latest => addInterviewNote(latest, { text, url, lang: lang.lang }, id));
      setNotice('面经已收进来。');
    });
  }
  async function deleteInterview(target: CompanyPack, note: Source) {
    if (!window.confirm(`删除「${noteTitle(note)}」这篇面经？`)) return;
    await run(async () => {
      await updatePack(target.id, latest => removeInterviewNote(latest, note.id));
      setNotice('面经已删除。');
    });
  }
  async function openInterviewPrep(packId: string) {
    await run(async () => {
      await browser.tabs.create({ url: browser.runtime.getURL('/manager.html') + managerHash({ page: 'prep', packId }) });
    });
  }
  async function remove(target: CompanyPack) {
    locallyDeleted.current.add(target.id);
    await run(async () => { const remaining = (await readPacks()).filter(p => p.id !== target.id); await writePacks(remaining); setPacks(remaining); if (currentPack.current?.id === target.id) setPack(undefined); setNotice('岗位已删除。'); });
    locallyDeleted.current.delete(target.id);
  }
  async function startApply() {
    if (!pack) return;
    const score = isMatchV2(pack.match) ? lowExperienceScore(pack.match) : null;
    if (score !== null) { setGate(true); return; }
    await confirmApply();
  }
  async function confirmApply() { if (pack) await run(async () => { await updatePack(pack.id, withApplyStarted); setGate(false); setStep('tailor'); }); }
  async function finishResume(resume: 'done' | 'skipped') { if (pack) await run(async () => { await updatePack(pack.id, current => withResumeStep(current, resume)); setStep('go'); }); }
  async function openApply() {
    if (!pack) return;
    await run(async () => {
      const url = applyUrlOf(pack); if (!url || !isHttpUrl(url)) throw new Error('请先粘贴有效的 http 或 https 投递链接。');
      const tab = await browser.tabs.create({ url, active: true }); if (tab.id === undefined) throw new Error('没有成功打开投递标签页，请重试。');
      await rememberApplyTab(pack.id, tab.id); setApplyTabs(prev => ({ ...prev, [pack.id]: tab.id! }));
      await updatePack(pack.id, current => { const progress = progressOf(current); return { ...current, progress: { ...progress, applyOpenedAt: progress.applyOpenedAt ?? new Date().toISOString() } }; });
      setStep('fill'); setPage(prev => ({ ...prev, tabId: tab.id, url }));
    });
  }
  async function retryMatch() { if (pack) await run(async () => { const [profile, settings] = await Promise.all([readProfile(), readSettings()]); if (!settings.apiKey) throw new Error('请先在管理页填写 API key。'); await refreshMatch(pack, profile, engineFactory({ apiKey: settings.apiKey })); }); }
  async function switchLanguage(lang: Lang) { if (pack && isMatchV2(pack.match) && langConflict(pack.lang, pack.match)?.lang === lang) await run(async () => { await updatePack(pack.id, current => ({ ...current, lang, jd: { ...current.jd, lang } })); setLanguage(lang); }); }
  const status = <div className="status" aria-live="polite">{locked && <p role="status">正在处理…</p>}{error && <p role="alert" className="error">{error}</p>}{notice && <p role="status">{notice}</p>}</div>;
  const formPack = packs?.find(p => onForm(p));
  const here = formPack ?? packs?.find(p => !!p.jd.url && p.jd.url.split('#')[0] === page.url.split('#')[0]);
  const manager = <a className="manager-link" href={`/manager.html${managerHash({ page: 'resume' })}`} target="_blank" rel="noreferrer"><span><strong>个人资料与 API key</strong><small>简历、网申常用资料、想法、深度履历</small></span><span aria-hidden="true">↗</span></a>;
  if (!pack && group) return <main className="sidebar"><div className="sb-scroll group-screen">{status}<JobsGroup packs={packs ?? []} group={group} query={query} sort={sort} disabled={locked} onQuery={setQuery} onSort={setSort} onBack={() => { setListGroup(undefined); setQuery(''); setSort('recent'); }} onOpen={openPack} /></div></main>;
  if (!pack) return <main className="sidebar" data-step="match"><div className="sb-scroll home">
    <section className="paper now"><p className="cap">你正在看的网页</p>{here ? <><h2>{formPack ? `${here.company || '这家公司'}的网申表` : `${here.company || '公司名待填写'}，${here.role || '岗位名待填写'}`}</h2><p>{formPack ? '打开这个岗位，就能边点框边填。' : '这个岗位已经收过了。'}</p><button className="big" disabled={locked} onClick={() => openPack(here)}>{formPack ? '继续填这家' : '打开这个岗位'}</button></> : <><h2>这一页像是岗位描述</h2><p>选中岗位描述的文字，收进来，看看值不值得投。</p><button className="big" disabled={locked} onClick={collect}>收进来</button></>}{status}</section>
    {!packs && <p className="cap">正在读取岗位…</p>}
    <JobsHome packs={packs ?? []} disabled={locked || !packs} onGroup={setListGroup} onOpen={target => { openPack(target); if (groupOf(target) === 'interviewing') setStep('interview'); }} />
    {manager}
  </div></main>;
  const progress = progressOf(pack);
  const complete: Record<PackStep, boolean> = { match: pack.stage !== 'collected', tailor: progress.resume !== 'todo', go: !!progress.applyOpenedAt, fill: !!progress.formDoneAt, interview: !!pack.interviewPack };
  const save = (update: (current: CompanyPack) => CompanyPack) => updatePack(pack.id, update);
  let primary = ''; let primaryAction = () => {}; let secondary = ''; let secondaryAction = () => {}; let note = '';
  if (step === 'match') {
    primary = gate ? '继续投' : pack.stage === 'collected' ? '我要投' : '继续投递'; primaryAction = () => { if (gate) void confirmApply(); else if (pack.stage === 'collected') void startApply(); else setStep('tailor'); };
    secondary = gate ? '先不投' : ''; secondaryAction = () => setGate(false); note = gate ? '' : '点了以后分三步走：改简历、去投递页、填网申。';
  } else if (step === 'tailor') { primary = !pack.tailoring ? '生成改动清单' : tailorIndex < tailorCount - 1 ? '下一条' : tailorIndex < tailorCount ? '看改好的全文' : '改完了'; primaryAction = () => { if (!pack.tailoring) void tailorRef.current?.generate(); else if (tailorIndex < tailorCount) setTailorIndex(tailorIndex + 1); else void finishResume('done'); }; secondary = '跳过，不改简历'; secondaryAction = () => void finishResume('skipped'); note = '你在 Word 里照着改，再导出 PDF。插件不替你改文件。';
  } else if (step === 'go') { primary = progress.applyOpenedAt ? '重新打开投递页' : '打开投递页'; primaryAction = () => void openApply(); secondary = '回到改简历'; secondaryAction = () => setStep('tailor'); note = '打开后，在网页上点一个框，再选要填的内容。';
  } else if (step === 'fill') { primary = progress.formDoneAt ? '已标记填完' : '填完了'; primaryAction = () => void run(async () => { await save(current => progressOf(current).formDoneAt ? current : withFormDone(current)); setStep('interview'); }); secondary = '重新打开投递页'; secondaryAction = () => void openApply(); note = filled[pack.id]?.length ? `已填 ${filled[pack.id]!.length} 个框。提交按钮要你自己点。` : '提交按钮要你自己点。';
  } else {
    const canMark = groupOf(pack) !== 'interviewing' && groupOf(pack) !== 'ended';
    const prepLabel = '到管理页准备面试';
    const openPrep = () => void openInterviewPrep(pack.id);
    primary = canMark ? '拿到面试了' : prepLabel;
    primaryAction = canMark ? () => void run(() => save(current => advanceGroup(current, 'interviewing'))) : openPrep;
    secondary = canMark ? prepLabel : '重新查看匹配';
    secondaryAction = canMark ? openPrep : () => setStep('match');
    note = '面试准备包在管理页生成和查看。';
  }
  return <main className="sidebar pack-screen" data-step={step}>
    <header className="head"><div className="head-top"><button className="link" aria-label="返回我的投递" disabled={locked} onClick={closePack}>‹ 我的投递</button><GroupControl key={pack.id} pack={pack} disabled={locked} onChange={(group, reason) => void run(() => save(current => setGroup(current, group, reason)))} /></div><p className="head-title"><strong>{pack.company || '公司名待填写'}</strong><span>{pack.role || '岗位名待填写'}</span></p>
      <nav className="rail" aria-label="进度">{PACK_STEPS.map(k => <button key={k} disabled={locked || (k !== 'match' && k !== 'interview' && pack.stage === 'collected')} aria-current={step === k ? 'step' : undefined} className={step === k ? 'on' : complete[k] ? 'past' : ''} onClick={() => { setStep(k); setGate(false); }}><i className={k === 'interview' && complete[k] ? 'step-check' : undefined} aria-hidden="true">{complete[k] ? '✓' : ''}</i>{PACK_STEP_LABELS[k]}</button>)}</nav>
    </header>
    <div className="sb-scroll step-body">{status}
      {step === 'match' && <>{gate ? <><h2>先提醒一句</h2><p className="note warn">{lowExperienceMessage(isMatchV2(pack.match) ? lowExperienceScore(pack.match)! : 0)}</p></> : <><SidebarMatch pack={pack} disabled={locked} onSwitchLanguage={switchLanguage} />{!isMatchV2(pack.match) && <button disabled={locked} onClick={retryMatch}>生成匹配度</button>}<details className="more"><summary>收进来的岗位原文</summary><pre>{pack.jd.text}</pre></details></>}
        <details className="pack-actions"><summary>这个岗位的设置</summary><button className="link" onClick={() => { setEditing(!editing); setCompany(pack.company); setRole(pack.role); }}>修改名称</button><button className="link" disabled={locked} onClick={() => void remove(pack)}>删除岗位</button></details>
        {editing && <form className="paper step-paper" onSubmit={e => { e.preventDefault(); void run(async () => { await save(current => ({ ...current, company: company.trim(), role: role.trim() })); setEditing(false); }); }}><fieldset disabled={locked}><label>公司名<input value={company} onChange={e => setCompany(e.target.value)} /></label><label>岗位名<input value={role} onChange={e => setRole(e.target.value)} /></label><button>保存名称</button></fieldset></form>}
      </>}
      {step === 'tailor' && <TailoringPanel ref={tailorRef} key={`${pack.id}:tailor`} pack={pack} onSave={save} engineFactory={engineFactory} lang={language} onLanguageChange={setLanguage} index={tailorIndex} onIndexChange={setTailorIndex} onVisibleCount={setTailorCount} onBusyChange={setChildBusy} />}
      {step === 'go' && <><h2>去投递</h2><section className="paper step-paper"><h3>投递页</h3><p className="url">{applyUrlOf(pack) ?? '还没有投递链接'}</p>{linkEditing ? <><label>投递链接<input placeholder="粘贴投递页的网址" value={link} onChange={e => setLink(e.target.value)} /></label><div className="btns"><button disabled={locked} onClick={() => void run(async () => { const url = link.trim(); if (!isHttpUrl(url)) throw new Error('请填写有效的 http 或 https 网址，其他内容不能保存。'); await save(current => ({ ...current, applyUrl: url })); setLinkEditing(false); setNotice('投递链接已保存'); })}>保存链接</button><button className="link" onClick={() => setLinkEditing(false)}>取消</button></div></> : <button className="link" onClick={() => { setLink(applyUrlOf(pack) ?? ''); setLinkEditing(true); }}>{applyUrlOf(pack) ? '不是这个网址？粘贴投递链接' : '＋ 填上投递链接'}</button>}</section><p className="cap">打开投递页后，点中一个框，再从侧边栏选择要填的内容。</p></>}
      {step === 'fill' && <>{!onForm(pack) && <div className="note warn">你现在看的不是这家公司的投递页。</div>}<FillAssistant key={`${pack.id}:fill`} target={focused} connection={connection} lang={language} pack={pack} onSave={save} engineFactory={engineFactory} onBusyChange={setChildBusy} onFilled={target => setFilled(prev => ({ ...prev, [pack.id]: [...new Set([...(prev[pack.id] ?? []), JSON.stringify([target.tabId, target.frameId, target.field.fieldToken])])] }))} /></>}
      {step === 'interview' && <InterviewPanel pack={pack} disabled={locked} onCollect={() => void collectInterview(pack)} onRemove={item => void deleteInterview(pack, item)} />}
    </div>
    <footer className="foot"><button className="big" disabled={locked} onClick={primaryAction}>{primary}</button>{secondary && <button className="link" disabled={locked} onClick={secondaryAction}>{secondary}</button>}<p className="cap">{note}</p></footer>
  </main>;
}
