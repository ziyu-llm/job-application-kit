import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { addInterviewNote, advanceGroup, applyUrlOf, currentJobStep, groupOf, isApplyPageUrl, isExtensionMessage, isHttpUrl, isMatchV2, langConflict, lowExperienceMessage, lowExperienceScore, managerHash, NoResumeError, NO_RESUME_MESSAGE, noteTitle, JOB_STEPS, JOB_STEP_LABELS, progressOf, removeInterviewNote, setGroup, withApplyStarted, withFormDone, withResumeStep, type Job, type EngineApi, type EngineOptions, type Lang, type JobGroup, type JobSort, type JobStep, type RadarData, type Source } from '../../contracts';
import { addJob, readJobs, readProfile, readRadar, readSettings, updateJobs, watchJobs, watchRadar } from '../../storage';
import { newJobCount } from '../../radar';
import { readApplyTabs, rememberApplyTab, watchApplyTabs } from '../../storage/apply-tabs';
import { findDuplicateJob } from '../../storage/jobs';
import { getEngine } from '../../storage/engine-client';
import { pageConnection, type FocusedTarget, type PanelConnection } from './connection';
import { matchJob, jobFromSelection } from './model';
import { useToday } from './useToday';
import { SidebarMatch } from './SidebarMatch';
import { AutofillCard } from './AutofillCard';
import { JobResumeFile } from './JobResumeFile';
import { useFormWatch } from './form-watch';
import { FillAssistant } from './FillAssistant';
import { TailoringPanel, type TailoringHandle } from './TailoringPanel';
import { GroupControl, JobsGroup, JobsHome } from './Jobs';
import { InterviewPanel } from './InterviewPanel';
import '../../styles/theme.css';
import './style.css';

const errorText = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试。';
/** 换页后再读几次网页的时间点（毫秒，从换页算起）：很多招聘网站先打开空壳，过几秒才放岗位描述，只读一次会一直说「不像岗位描述」 */
const REREAD_AT = [500, 1_000, 2_000, 3_000, 5_000, 8_000, 12_000, 20_000, 30_000];
/**
 * 这一页读出来是什么：job 像岗位描述；other 读到了、不像；loading 还在加载；
 * unread 读不了（Chrome 自带页面、应用商店）；
 * stale 网页里跑的是旧版插件（换了文件但没在 chrome://extensions 重新加载），它不会回答像不像。
 * 后三种不能说成「不像岗位描述」。
 */
type PageKind = 'job' | 'other' | 'loading' | 'unread' | 'stale';
const PAGE_HINTS: Record<PageKind, { title: string; text: string }> = {
  job: { title: '这一页像是岗位描述', text: '选中岗位描述，点击「收进来」生成匹配度。' },
  other: { title: '这一页不像岗位描述', text: '如识别有误，选中岗位描述后仍可收进来。' },
  loading: { title: '正在读取网页…', text: '网页加载完成后自动识别。' },
  unread: { title: '无法读取这个网页', text: 'Chrome 自带页面和应用商店不支持读取，其他网页请刷新后重试。' },
  stale: { title: '插件需要重新加载', text: '打开 chrome://extensions，点击本插件的刷新按钮。' },
};
function pageKind(answer: { jobLike?: boolean } | null, loading: boolean): PageKind {
  if (answer?.jobLike) return 'job';
  if (loading) return 'loading';
  if (!answer) return 'unread';
  return answer.jobLike === undefined ? 'stale' : 'other';
}
export function App({ connection = pageConnection, engineFactory = getEngine }: { connection?: PanelConnection; engineFactory?: (options: EngineOptions) => EngineApi }) {
  const [focused, setFocused] = useState<FocusedTarget | null>(null);
  const [page, setPage] = useState<{ url: string; tabId?: number; lang: Lang; kind: PageKind; title?: string }>({ url: '', lang: 'zh', kind: 'loading' });
  const [applyTabs, setApplyTabs] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<Job[]>();
  const [job, setJob] = useState<Job>();
  const [radar, setRadar] = useState<RadarData>();
  const today = useToday();
  const [group, setListGroup] = useState<JobGroup>();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<JobSort>('recent');
  const [step, setStep] = useState<JobStep>('match');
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
  const form = useFormWatch(connection, page.tabId, page.url, job ? language : page.lang, job);
  const currentJob = useRef(job); currentJob.current = job;
  const locallyDeleted = useRef(new Set<string>());
  useEffect(() => {
    let active = true; let version = 0; let timers: ReturnType<typeof setTimeout>[] = [];
    const read = () => {
      const request = ++version;
      // URL 直接从标签页拿；没有 content script 的页面也能识别已记下的投递标签页。
      void Promise.all([browser.tabs.query({ active: true, currentWindow: true }), connection.request({ type: 'GET_PAGE_LANG' }).catch(() => null)]).then(([tabs, message]) => {
        if (!active || request !== version) return;
        const langMessage = isExtensionMessage(message) && message.type === 'PAGE_LANG' ? message : null;
        setPage({ tabId: tabs[0]?.id, url: tabs[0]?.url ?? langMessage?.url ?? '', lang: langMessage?.lang.lang ?? 'zh', kind: pageKind(langMessage, tabs[0]?.status === 'loading'), title: tabs[0]?.title });
      }).catch(() => {});
    };
    const stopReread = () => { timers.forEach(clearTimeout); timers = []; };
    const load = () => { stopReread(); read(); timers = REREAD_AT.map(ms => setTimeout(read, ms)); };
    load(); const unpage = connection.subscribe(load); const unfocus = connection.subscribeFocused(setFocused);
    let tabsChanged = false;
    const untabs = watchApplyTabs(tabs => { tabsChanged = true; if (active) setApplyTabs(tabs); });
    void readApplyTabs().then(tabs => { if (active && !tabsChanged) setApplyTabs(tabs); }).catch(() => {});
    return () => { active = false; stopReread(); unpage(); unfocus(); untabs(); };
  }, [connection]);
  useEffect(() => {
    let active = true; let changed = false;
    const unsubscribe = watchJobs(next => {
      if (!active) return; changed = true; setJobs(next);
      const current = currentJob.current; if (!current) return;
      const updated = next.find(p => p.id === current.id); currentJob.current = updated; setJob(updated);
      if (!updated) { setEditing(false); if (!locallyDeleted.current.has(current.id)) { setError(''); setNotice('这个岗位已在别处删除'); } }
    });
    void readJobs().then(next => { if (active && !changed) setJobs(next); }).catch(() => { if (active) setError('岗位读取失败，请重新打开侧边栏。'); });
    return () => { active = false; unsubscribe(); };
  }, []);
  // 岗位雷达的数据只用来写首页那一行，读不到就不显示，不挡别的
  useEffect(() => {
    let active = true; let changed = false;
    const unsubscribe = watchRadar(next => { changed = true; if (active) setRadar(next); });
    void readRadar().then(next => { if (active && !changed) setRadar(next); }).catch(() => {});
    return () => { active = false; unsubscribe(); };
  }, []);
  function onForm(target: Job) { return target.stage !== 'collected' && ((page.tabId !== undefined && applyTabs[target.id] === page.tabId) || isApplyPageUrl(page.url, target)); }
  // 只在页面/关联标签页发生变化时自动切步，不干扰用户点击进度条回看其他步骤。
  useEffect(() => { const current = currentJob.current; if (current && onForm(current)) setStep('fill'); }, [page.url, page.tabId, applyTabs]);
  // 所有打开岗位的入口都走这里：「面试中」的岗位一律停在面试（任务单 15），其余在投递页上停填网申，否则停在第一件没做的事。
  function openJob(next: Job) {
    currentJob.current = next; setJob(next); setTailorIndex(0); setTailorCount(next.tailoring?.changes.length ?? 0);
    setLanguage(next.tailoring?.lang ?? next.lang); setStep(groupOf(next) === 'interviewing' ? 'interview' : onForm(next) ? 'fill' : currentJobStep(next));
    setGate(false); setEditing(false); setLinkEditing(false); setError(''); setNotice('');
  }
  async function updateJob(id: string, update: (current: Job) => Job) {
    const done: Job[] = [];
    await updateJobs([id], current => { const next = update(current); done.push(next); return next; });
    if (!done.length) throw new Error('这个岗位已被删除。');
    // 详情和列表都用刚读到的：存完到读到的这一会儿，管理页可能又改了这个岗位
    const all = await readJobs(); setJobs(all);
    const latest = all.find(item => item.id === id);
    if (latest && currentJob.current?.id === id) { currentJob.current = latest; setJob(latest); }
  }
  function closeJob() {
    currentJob.current = undefined; setJob(undefined); setError(''); setNotice('');
  }
  async function refreshMatch(target: Job, profile: Awaited<ReturnType<typeof readProfile>>, engine: EngineApi) {
    const result = await matchJob(target, profile, engine);
    await updateJob(target.id, current => ({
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
      const draft = jobFromSelection(message, message.lang.lang, crypto.randomUUID(), new Date().toISOString());
      const existing = await addJob(draft, all => findDuplicateJob(all, draft.jd));
      setJobs(await readJobs()); openJob(existing ?? draft);
      if (existing) { setNotice('这个岗位已经收过了'); return; }
      setStep('match');
      const [profile, settings] = await Promise.all([readProfile(), readSettings()]);
      if (!settings.apiKey) throw new Error('岗位描述已保存。请在主页面填写 API key 后，点击「生成匹配度」。');
      await refreshMatch(draft, profile, engineFactory({ apiKey: settings.apiKey }));
      setNotice('已收进来。');
    });
  }
  async function collectInterview(target: Job) {
    await run(async () => {
      const { text, url, lang } = await getSelection();
      const id = crypto.randomUUID();
      await updateJob(target.id, latest => addInterviewNote(latest, { text, url, lang: lang.lang }, id));
      setNotice('面经已收进来。');
    });
  }
  async function deleteInterview(target: Job, note: Source) {
    if (!window.confirm(`删除「${noteTitle(note)}」这篇面经？`)) return;
    await run(async () => {
      await updateJob(target.id, latest => removeInterviewNote(latest, note.id));
      setNotice('面经已删除。');
    });
  }
  async function openInterviewPrep(jobId: string) {
    await run(async () => {
      await browser.tabs.create({ url: browser.runtime.getURL('/manager.html') + managerHash({ page: 'prep', jobId }) });
    });
  }
  async function remove(target: Job) {
    locallyDeleted.current.add(target.id);
    await run(async () => { await updateJobs([target.id], () => null); setJobs(await readJobs()); if (currentJob.current?.id === target.id) setJob(undefined); setNotice('岗位已删除。'); });
    locallyDeleted.current.delete(target.id);
  }
  async function startApply() {
    if (!job) return;
    const score = isMatchV2(job.match) ? lowExperienceScore(job.match) : null;
    if (score !== null) { setGate(true); return; }
    await confirmApply();
  }
  async function confirmApply() { if (job) await run(async () => { await updateJob(job.id, withApplyStarted); setGate(false); setStep('tailor'); }); }
  async function finishResume(resume: 'done' | 'skipped') { if (job) await run(async () => { await updateJob(job.id, current => withResumeStep(current, resume)); setStep('go'); }); }
  async function openApply() {
    if (!job) return;
    await run(async () => {
      const url = applyUrlOf(job); if (!url || !isHttpUrl(url)) throw new Error('请先粘贴有效的 http 或 https 投递链接。');
      const tab = await browser.tabs.create({ url, active: true }); if (tab.id === undefined) throw new Error('没有成功打开投递标签页，请重试。');
      await rememberApplyTab(job.id, tab.id); setApplyTabs(prev => ({ ...prev, [job.id]: tab.id! }));
      await updateJob(job.id, current => { const progress = progressOf(current); return { ...current, progress: { ...progress, applyOpenedAt: progress.applyOpenedAt ?? new Date().toISOString() } }; });
      setStep('fill'); setPage(prev => ({ ...prev, tabId: tab.id, url }));
    });
  }
  async function retryMatch() { if (job) await run(async () => { const [profile, settings] = await Promise.all([readProfile(), readSettings()]); if (!settings.apiKey) throw new Error('请先在主页面填写 API key。'); await refreshMatch(job, profile, engineFactory({ apiKey: settings.apiKey })); }); }
  async function switchLanguage(lang: Lang) { if (job && isMatchV2(job.match) && langConflict(job.lang, job.match)?.lang === lang) await run(async () => { await updateJob(job.id, current => ({ ...current, lang, jd: { ...current.jd, lang } })); setLanguage(lang); }); }
  const status = <div className="status" aria-live="polite">{locked && <p role="status">正在处理…</p>}{error && <p role="alert" className="error">{error}</p>}{notice && <p role="status">{notice}</p>}</div>;
  const formJob = jobs?.find(p => onForm(p));
  const here = formJob ?? jobs?.find(p => !!p.jd.url && p.jd.url.split('#')[0] === page.url.split('#')[0]);
  const newJobs = radar ? newJobCount(radar, today) : 0;
  const manager = <a className="manager-link" href={`/manager.html${managerHash({ page: 'resume' })}`} target="_blank" rel="noreferrer"><span><strong>个人资料与 API key</strong><small>简历、网申常用资料、开放题、深度履历</small></span><span aria-hidden="true">↗</span></a>;
  if (!job && group) return <main className="sidebar"><div className="sb-scroll group-screen">{status}<JobsGroup jobs={jobs ?? []} group={group} query={query} sort={sort} disabled={locked} onQuery={setQuery} onSort={setSort} onBack={() => { setListGroup(undefined); setQuery(''); setSort('recent'); }} onOpen={openJob} /></div></main>;
  // 没收过的网申页在首页直接填；收过的走「继续填这家」，进岗位里填。
  // 认出网申表时放最上面；只有零星一两个能填的框时放在下面；一个都没有就不放
  const autofill = !formJob && (page.kind === 'job' || page.kind === 'other') && (form.onForm || !!form.look?.pending.length) ? <AutofillCard look={form.look} settling={form.settling} connection={connection} tabId={page.tabId} url={page.url} title={page.title} lang={page.lang} /> : null;
  // 网申页上只留一张卡片。同一页里也有岗位描述、或这个岗位已经收过，下面给一行小字
  const onForms = form.onForm && !!autofill;
  if (!job) return <main className="sidebar" data-step="match"><div className="sb-scroll home">
    {onForms && autofill}
    {onForms && focused && <FillAssistant brief target={focused} connection={connection} lang={page.lang} />}
    {!onForms && <section className="paper now"><p className="cap">你正在看的网页</p>{here ? <><h2>{formJob ? `${here.company || '这家公司'}的网申表` : `${here.company || '公司名待填写'}，${here.role || '岗位名待填写'}`}</h2><p>{formJob ? '打开岗位，继续填写网申。' : '这个岗位已经收过了。'}</p><button className="big" disabled={locked} onClick={() => { openJob(here); if (formJob) setStep('fill'); }}>{formJob ? '继续填这家' : '打开这个岗位'}</button></> : <><h2>{PAGE_HINTS[page.kind].title}</h2><p>{PAGE_HINTS[page.kind].text}</p><button className={page.kind === 'job' ? 'big' : 'big ghost'} disabled={locked} onClick={collect}>收进来</button></>}{status}</section>}
    {onForms && (here ? <button className="manager-link" disabled={locked} onClick={() => openJob(here)}><span><strong>打开这个岗位</strong><small>{here.company || '公司名待填写'}，{here.role || '岗位名待填写'}</small></span><span aria-hidden="true">›</span></button>
      : page.kind === 'job' && <button className="manager-link" disabled={locked} onClick={collect}><span><strong>收下这个岗位</strong><small>选中岗位描述后点这里，生成匹配度</small></span><span aria-hidden="true">›</span></button>)}
    {onForms && status}
    {!onForms && autofill}
    {newJobs > 0 && <a className="radar-hint" href={`/manager.html${managerHash({ page: 'radar' })}`} target="_blank" rel="noreferrer"><span>今天有 <b>{newJobs}</b> 个新岗位</span><span aria-hidden="true">›</span></a>}
    {!jobs && <p className="cap">正在读取岗位…</p>}
    <JobsHome jobs={jobs ?? []} disabled={locked || !jobs} onGroup={setListGroup} onOpen={openJob} />
    {manager}
  </div></main>;
  const progress = progressOf(job);
  const complete: Record<JobStep, boolean> = { match: job.stage !== 'collected', tailor: progress.resume !== 'todo', go: !!progress.applyOpenedAt, fill: !!progress.formDoneAt, interview: !!job.interviewPack };
  const save = (update: (current: Job) => Job) => updateJob(job.id, update);
  let primary = ''; let primaryAction = () => {}; let secondary = ''; let secondaryAction = () => {}; let note = '';
  if (step === 'match') {
    primary = gate ? '继续投递' : job.stage === 'collected' ? '我要投' : '继续投递'; primaryAction = () => { if (gate) void confirmApply(); else if (job.stage === 'collected') void startApply(); else setStep('tailor'); };
    secondary = gate ? '先不投' : ''; secondaryAction = () => setGate(false); note = '';
  } else if (step === 'tailor') { primary = !job.tailoring ? '生成改动清单' : tailorIndex < tailorCount - 1 ? '下一条' : tailorIndex < tailorCount ? '看改后全文' : '改完了'; primaryAction = () => { if (!job.tailoring) void tailorRef.current?.generate(); else if (tailorIndex < tailorCount) setTailorIndex(tailorIndex + 1); else void finishResume('done'); }; secondary = '跳过，不改简历'; secondaryAction = () => void finishResume('skipped'); note = '请在 Word 中修改并导出 PDF。';
  } else if (step === 'go') { primary = progress.applyOpenedAt ? '重新打开投递页' : '打开投递页'; primaryAction = () => void openApply(); secondary = '回到改简历'; secondaryAction = () => setStep('tailor'); note = '';
  } else if (step === 'fill') { primary = progress.formDoneAt ? '已标记填完' : '填完了'; primaryAction = () => void run(async () => { await save(current => progressOf(current).formDoneAt ? current : withFormDone(current)); setStep('interview'); }); secondary = '重新打开投递页'; secondaryAction = () => void openApply(); note = filled[job.id]?.length ? `已填 ${filled[job.id]!.length} 个框。请自行点击提交。` : '请自行点击提交。';
  } else {
    const canMark = groupOf(job) !== 'interviewing' && groupOf(job) !== 'ended';
    const prepLabel = '到主页面准备面试';
    const openPrep = () => void openInterviewPrep(job.id);
    primary = canMark ? '拿到面试了' : prepLabel;
    primaryAction = canMark ? () => void run(() => save(current => advanceGroup(current, 'interviewing'))) : openPrep;
    secondary = canMark ? prepLabel : '重新查看匹配';
    secondaryAction = canMark ? openPrep : () => setStep('match');
    note = '';
  }
  return <main className="sidebar pack-screen" data-step={step}>
    <header className="head"><div className="head-top"><button className="link" aria-label="返回我的投递" disabled={locked} onClick={closeJob}>‹ 我的投递</button><GroupControl key={job.id} job={job} disabled={locked} onChange={(group, reason) => void run(() => save(current => setGroup(current, group, reason)))} /></div><p className="head-title"><strong>{job.company || '公司名待填写'}</strong><span>{job.role || '岗位名待填写'}</span></p>
      <nav className="rail" aria-label="进度">{JOB_STEPS.map(k => <button key={k} disabled={locked || (k !== 'match' && k !== 'interview' && job.stage === 'collected')} aria-current={step === k ? 'step' : undefined} className={step === k ? 'on' : complete[k] ? 'past' : ''} onClick={() => { setStep(k); setGate(false); }}><i className={k === 'interview' && complete[k] ? 'step-check' : undefined} aria-hidden="true">{complete[k] ? '✓' : ''}</i>{JOB_STEP_LABELS[k]}</button>)}</nav>
    </header>
    <div className="sb-scroll step-body">{status}
      {step === 'match' && <>{gate ? <><h2>匹配度提醒</h2><p className="note warn">{lowExperienceMessage(isMatchV2(job.match) ? lowExperienceScore(job.match)! : 0)}</p></> : <><SidebarMatch job={job} disabled={locked} onSwitchLanguage={switchLanguage} />{!isMatchV2(job.match) && <button disabled={locked} onClick={retryMatch}>生成匹配度</button>}<details className="more"><summary>岗位描述</summary><pre>{job.jd.text}</pre></details></>}
        <details className="pack-actions"><summary>这个岗位的设置</summary><button className="link" onClick={() => { setEditing(!editing); setCompany(job.company); setRole(job.role); }}>修改名称</button><button className="link" disabled={locked} onClick={() => void remove(job)}>删除岗位</button></details>
        {editing && <form className="paper step-paper" onSubmit={e => { e.preventDefault(); void run(async () => { await save(current => ({ ...current, company: company.trim(), role: role.trim() })); setEditing(false); }); }}><fieldset disabled={locked}><label>公司名<input value={company} onChange={e => setCompany(e.target.value)} /></label><label>岗位名<input value={role} onChange={e => setRole(e.target.value)} /></label><button>保存名称</button></fieldset></form>}
      </>}
      {step === 'tailor' && <TailoringPanel ref={tailorRef} key={`${job.id}:tailor`} job={job} onSave={save} engineFactory={engineFactory} lang={language} onLanguageChange={setLanguage} index={tailorIndex} onIndexChange={setTailorIndex} onVisibleCount={setTailorCount} onBusyChange={setChildBusy} />}
      {step === 'go' && <><h2>去投递</h2><section className="paper step-paper"><h3>投递页</h3><p className="url">{applyUrlOf(job) ?? '还没有投递链接'}</p>{linkEditing ? <><label>投递链接<input placeholder="粘贴投递页的网址" value={link} onChange={e => setLink(e.target.value)} /></label><div className="btns"><button disabled={locked} onClick={() => void run(async () => { const url = link.trim(); if (!isHttpUrl(url)) throw new Error('请填写有效的 http 或 https 网址，其他内容不能保存。'); await save(current => ({ ...current, applyUrl: url })); setLinkEditing(false); setNotice('投递链接已保存'); })}>保存链接</button><button className="link" onClick={() => setLinkEditing(false)}>取消</button></div></> : <button className="link" onClick={() => { setLink(applyUrlOf(job) ?? ''); setLinkEditing(true); }}>{applyUrlOf(job) ? '修改投递链接' : '＋ 填上投递链接'}</button>}</section><p className="cap">在投递页点击输入框，即可从侧边栏选择内容填入。</p></>}
      {step === 'fill' && <>{!onForm(job) && <div className="note warn">当前网页不是该岗位的投递页。</div>}<AutofillCard look={form.look} settling={form.settling} connection={connection} tabId={page.tabId} url={page.url} lang={language} job={job} /><JobResumeFile key={`${job.id}:file`} job={job} lang={language} disabled={locked} onSave={save} />{focused && <FillAssistant key={`${job.id}:fill`} target={focused} connection={connection} lang={language} job={job} onSave={save} engineFactory={engineFactory} onBusyChange={setChildBusy} onFilled={target => setFilled(prev => ({ ...prev, [job.id]: [...new Set([...(prev[job.id] ?? []), JSON.stringify([target.tabId, target.frameId, target.field.fieldToken])])] }))} />}</>}
      {step === 'interview' && <InterviewPanel job={job} disabled={locked} onCollect={() => void collectInterview(job)} onRemove={item => void deleteInterview(job, item)} />}
    </div>
    <footer className="foot"><button className="big" disabled={locked} onClick={primaryAction}>{primary}</button>{secondary && <button className="link" disabled={locked} onClick={secondaryAction}>{secondary}</button>}{note && <p className="cap">{note}</p>}</footer>
  </main>;
}
