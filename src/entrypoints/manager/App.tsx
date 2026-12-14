import { useEffect, useRef, useState } from 'react';
import { groupCounts, isPlausibleApiKey, managerHash, JOB_GROUPS, JOB_GROUP_LABELS, parseManagerHash, type ManagerRoute, type JobGroup, type Lang, type Profile, type ProfileField, type ResumeDoc, type EngineOptions, type EngineApi, type RadarData, type StoredData } from '../../contracts';
import { readProfile, saveProfile, readRadar, readSettings, watchProfile, watchRadar, saveResumeFile, writeSettings } from '../../storage';
import { radarPageView, type ScoreBatch } from '../../radar';
import { getEngine } from '../../storage/engine-client';
import { maskApiKey, replaceFields, replaceResume, sameResumeText } from './model';
import { FormInfoPanel, FORM_GROUPS } from './FormInfoPanel';
import { ThoughtsPanel, DeepNotesPanel } from './ProfilePanels';
import { ResumePanel, resumeGaps } from './ResumePanel';
import { JobsPage } from './JobsPage';
import { TailorPage } from './TailorPage';
import { InterviewPrepPage } from './InterviewPrepPage';
import { BackupPanel } from './BackupPanel';
import { checkedCompanies, RadarPage, realRadarCheck } from './RadarPage';
import { RadarSettingsPage } from './RadarSettingsPage';
import { restoreManagerBackup, useManagerJobs } from './useManagerJobs';
import { useToday } from '../sidepanel/useToday';
import { useRadarCollect } from './useRadarCollect';
import { useRadarRun, type RadarCheck } from './useRadarRun';
import '../../styles/theme.css';
import './style.css';

const errorText = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。';
type PendingWork = 'reading-resume' | 'splitting-resume' | 'settings';

export function App({ engineFactory = getEngine, radarCheck = realRadarCheck, radarScore }: { engineFactory?: (opts: EngineOptions) => EngineApi; radarCheck?: RadarCheck; radarScore?: ScoreBatch }) {
  const [hashRoute, setHashRoute] = useState(() => parseManagerHash(window.location.hash));
  const [listGroup, setListGroup] = useState<JobGroup | undefined>(() => hashRoute?.page === 'jobs' ? hashRoute.group : undefined);
  const [navOpen, setNavOpen] = useState(false);
  const [defaultPage, setDefaultPage] = useState<'key' | 'resume'>('resume');
  const [lang, setLang] = useState<Lang>(() => (hashRoute?.page === 'resume' && hashRoute.lang) || 'zh');
  const { jobs, jobError } = useManagerJobs();
  // 日期变了整页重画，「新岗位」页的「今天」「明天起不再显示」跟着变
  const today = useToday();
  const radarCollect = useRadarCollect(engineFactory);
  const [profile, setProfile] = useState<Profile>();
  const [radar, setRadar] = useState<RadarData>();
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [keyEditing, setKeyEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingWork | null>(null);
  const [splitErrors, setSplitErrors] = useState<Partial<Record<Lang, string>>>({});
  /** 换上来的简历文字和原来不一样，等用户决定要不要重新识别 */
  const [changedResume, setChangedResume] = useState<ResumeDoc>();
  const [dirty, setDirty] = useState(false);
  const saveVersion = useRef(0);
  /** 这一页上次和本机一样时的资料。存的时候拿它对照，看出这一页改了哪几处 */
  const synced = useRef<Profile>(undefined);
  /** 正在存的次数：自己还在存的时候，收到的变化是自己前一次存的，不能拿来盖掉刚打的字 */
  const saving = useRef(0);
  const appliedHash = useRef(window.location.hash);
  // 雷达数据单独读，不挡着个人资料和其他页面；另一个管理页改了（不感兴趣、查询），这边也跟着变
  useEffect(() => {
    let active = true; let changed = false;
    const stop = watchRadar(next => { changed = true; if (active) setRadar(next); });
    readRadar().then(r => { if (active && !changed) setRadar(r); }).catch(() => { if (active) setError('新岗位读取失败，请重新打开管理页。'); });
    return () => { active = false; stop(); };
  }, []);
  useEffect(() => { let active = true;
    Promise.all([readProfile(), readSettings()]).then(([p, s]) => {
      if (active) {
        synced.current = p; setProfile(p); setSavedKey(s.apiKey);
        if (!s.apiKey && !p.resumes.zh && !p.resumes.en) setDefaultPage('key');
      }
    }).catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, []);
  // 另一个管理页改了资料，这边跟着显示新的
  // 收到通知后重新读一次，不用通知里带的那份：它可能是自己前一次存的，晚到了
  useEffect(() => watchProfile(() => {
    const version = saveVersion.current;
    // 读的这一会儿又打了字，就不换：换了会把刚打的字盖掉
    void readProfile().then(latest => { if (!saving.current && version === saveVersion.current) { synced.current = latest; setProfile(latest); } }).catch(() => {});
  }), []);
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      if (hash === appliedHash.current) return;
      appliedHash.current = hash;
      const route = parseManagerHash(hash);
      setHashRoute(route);
      if (route?.page === 'jobs') setListGroup(route.group);
      if (route?.page === 'resume' && route.lang) setLang(route.lang);
      setNavOpen(false);
      setError('');
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function change(next: Profile) {
    setProfile(next); setDirty(true); setNotice('');
    const version = ++saveVersion.current;
    // 马上存，不等防抖定时器或关页事件。
    saving.current++;
    try {
      const saved = await saveProfile(() => synced.current ?? next, next);
      if (version === saveVersion.current) { synced.current = saved; setProfile(saved); setDirty(false); }
      // 存的时候又打了字：画面上还没有别处改的，对照用这一页自己的，否则下次存会把别处改的当成这边删的
      else synced.current = next;
      return true;
    } catch {
      if (version === saveVersion.current) setError('资料自动保存失败，请保持页面打开并重新修改后重试。');
      return false;
    } finally { saving.current--; }
  }
  async function run(work: () => Promise<void>, task: PendingWork = 'settings') {
    setPending(task); setError(''); setNotice('');
    try { await work(); } catch (e) { setError(errorText(e)); } finally { setPending(null); }
  }
  const engine = () => engineFactory({ apiKey: savedKey ?? '' });
  // 岗位雷达打分（任务单 09）：用本机现在的简历和网申字段
  const scoreWithEngine: ScoreBatch = async jobs => {
    // 每一批都读现在的 key：查询要跑好几分钟，中途删掉或换了 key，后面的批次不能还用旧的
    const { apiKey } = await readSettings();
    if (!apiKey) throw new Error('请先在「API key」里填写 Claude API key，再进行评分。');
    return engineFactory({ apiKey }).scoreRadarBatch({ jobs, profile: await readProfile() });
  };
  const radarRun = useRadarRun({ check: radarCheck, score: radarScore ?? scoreWithEngine, onSaved: setRadar });
  async function splitResume(resume: ResumeDoc) {
    setPending('splitting-resume');
    setSplitErrors(errors => ({ ...errors, [resume.lang]: undefined }));
    try {
      if (!savedKey) throw new Error('请先填写 API key。');
      if (!resume.text.trim()) throw new Error('请先导入简历原文。');
      const fields = await engine().splitFields(resume);
      const latest = await readProfile();
      const original = latest.resumes[resume.lang];
      if (original?.importedAt !== resume.importedAt || original.text !== resume.text) {
        throw new Error('简历原文已更新，请刷新页面后重新识别简历。');
      }
      const next = replaceFields(latest, resume, fields);
      if (await change(next)) {
        const count = next.fields.filter(field => field.lang === resume.lang || field.lang === 'shared').length;
        setNotice(`已识别 ${count} 项内容，请逐项核对。`);
      }
    } catch (problem) {
      setSplitErrors(errors => ({ ...errors, [resume.lang]: errorText(problem) }));
    }
  }
  async function importResume(resume: ResumeDoc) {
    if (await change(replaceResume(await readProfile(), resume))) await splitResume(resume);
  }
  /** 选了一份简历文件。第一次导入：识别内容、存成网申上传的文件，一次做完。换一份：只换文件，文字变了再问要不要重新识别 */
  async function pickResume(file: File) {
    if (!/\.(docx|pdf)$/i.test(file.name)) throw new Error('请选择 .docx 或 .pdf 文件。');
    const read = async () => engine().extractResumeText({ data: await file.arrayBuffer(), fileName: file.name, lang });
    const before = await readProfile();
    // 还没识别出内容的，没有东西会被冲掉，和第一次导入一样
    if (!before.resumes[lang] || !before.fields.some(field => field.lang === lang)) {
      const resume = await read();
      // 存不下（太大）不挡着导入
      const kept = await saveResumeFile(file).catch(() => undefined);
      return importResume({ ...resume, ...(kept ? { file: kept } : {}) });
    }
    setChangedResume(undefined);
    const kept = await saveResumeFile(file);
    const keep = async (more: Partial<ResumeDoc> = {}) => {
      const latest = await readProfile(); const resume = latest.resumes[lang];
      return !!resume && await change({ ...latest, resumes: { ...latest.resumes, [lang]: { ...resume, ...more, file: kept } } });
    };
    let next: ResumeDoc;
    try { next = await read(); } catch (problem) {
      if (await keep()) throw new Error(`文件已换好，但简历内容没有更新：${errorText(problem)}`);
      return;
    }
    const same = sameResumeText(before.resumes[lang].text, next.text);
    if (!await keep(same ? { fileName: file.name } : {})) return;
    if (same) setNotice('简历文件已保存，以后填网申时自动上传。');
    else setChangedResume({ ...next, file: kept });
  }
  /** 先识别，成功了才换掉旧内容：识别失败时，手动改过的都还在 */
  async function rereadResume() {
    if (!changedResume) return;
    if (!savedKey) throw new Error('请先填写 API key。');
    const fields = await engine().splitFields(changedResume);
    if (!await change(replaceFields(replaceResume(await readProfile(), changedResume), changedResume, fields))) return;
    setChangedResume(undefined); setSplitErrors(errors => ({ ...errors, [changedResume.lang]: undefined }));
    setNotice('已按新简历更新内容，请逐项核对。');
  }
  async function restore(data: StoredData) {
    setPending('settings'); setNotice(''); setError('');
    try {
      const restored = await restoreManagerBackup(data);
      synced.current = restored; setProfile(restored);
      setRadar(await readRadar());
      setDirty(false);
      setSplitErrors({}); setChangedResume(undefined);
    } finally {
      setPending(null);
    }
  }
  const resumeProgress = pending === 'reading-resume' ? '正在读取简历…'
    : pending === 'splitting-resume' ? '正在识别简历…' : null;
  if (!profile) return <main><h1>个人资料</h1><p role={error ? 'alert' : 'status'}>{error || '正在读取本机资料…'}</p></main>;
  const noResume = !profile.resumes.zh && !profile.resumes.en;
  const route: ManagerRoute = hashRoute ?? { page: defaultPage };
  const panel = route.page;
  function navigate(next: ManagerRoute) {
    setHashRoute(next);
    if (next.page === 'jobs') setListGroup(next.group);
    setNavOpen(false);
    setError('');
    const hash = managerHash(next);
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    appliedHash.current = hash;
  }
  function updateField(field: ProfileField, patch: Partial<ProfileField>) {
    const nextField = { ...field, ...patch, ...(patch.value !== undefined ? { userEdited: true } : {}) };
    const fields = profile!.fields;
    if (fields.some(item => item.id === field.id)) change({ ...profile!, fields: fields.map(item => item.id === field.id ? nextField : item) });
    else if (nextField.value.trim()) change({ ...profile!, fields: [...fields, nextField] });
  }
  if (route.page === 'tailor' || route.page === 'prep') {
    const job = jobs?.find(item => item.id === route.jobId);
    const Page = route.page === 'prep' ? InterviewPrepPage : TailorPage;
    return job ? <Page key={job.id} job={job} profile={profile} engineFactory={engineFactory} onBack={() => navigate({ page: 'job', jobId: job.id })} />
      : <main className="tailor-page"><button className="link back-link" onClick={() => navigate({ page: 'jobs' })}>‹ 我的投递</button><p role={jobError ? 'alert' : 'status'}>{jobError || (jobs ? '这个岗位已不存在。' : '正在读取投递记录…')}</p></main>;
  }
  const formKeys = FORM_GROUPS.flatMap(group => group.keys);
  const filled = formKeys.filter(key => profile.formInfo?.[key]?.trim()).length;
  const group = route.page === 'jobs' ? route.group : listGroup;
  const jobsPage = panel === 'jobs' || panel === 'job';
  const counts = groupCounts(jobs ?? []);
  const gaps = resumeGaps(profile, profile.resumes[lang] ? lang : profile.resumes.zh ? 'zh' : 'en');
  const activeHash = jobsPage ? managerHash({ page: 'jobs', group }) : managerHash(panel === 'resume' ? { page: 'resume' } : route);
  const navLink = (target: ManagerRoute, label: string, status: string | number, dot?: JobGroup) => {
    const hash = managerHash(target);
    return <button type="button" key={hash} aria-label={label} aria-current={activeHash === hash ? 'page' : undefined} className={activeHash === hash ? 'on' : ''} onClick={() => navigate(target)}>
      <b>{dot && <span className="group-dot" data-group={dot} />}{label}</b><i>{status}</i>
    </button>;
  };
  const currentLabel = jobsPage ? (group ? JOB_GROUP_LABELS[group] : '我的投递')
    : ({ radar: '新岗位', 'radar-settings': '新岗位设置', resume: '简历', form: '网申常用资料', thoughts: '开放题', deep: '深度履历', key: 'API key', tailor: '改简历', prep: '面试准备', backup: '备份' } as const)[panel];
  return <main className="mg" data-panel={panel}>
    <aside className={`mg-side${navOpen ? ' is-open' : ''}`}><div><p className="mg-brand">Job Application</p>
      <button type="button" className="nav-toggle" aria-controls="manager-nav" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}><b>现在看：{currentLabel}</b><span>{navOpen ? '收起目录' : '打开目录'}</span></button>
      <nav id="manager-nav" aria-label="资料目录">
        {navLink({ page: 'radar' }, '新岗位', radar ? radarPageView(radar, today, 1).total : '')}
        {navLink({ page: 'jobs' }, '我的投递', jobs?.length ?? 0)}
        {JOB_GROUPS.map(item => navLink({ page: 'jobs', group: item }, JOB_GROUP_LABELS[item], counts[item], item))}
        <p>我的资料</p>
        {navLink({ page: 'resume' }, '简历', noResume ? '还没导入' : gaps ? `${gaps} 处未填` : '已导入')}
        {navLink({ page: 'form' }, '网申常用资料', `${filled} / ${formKeys.length}`)}
        {navLink({ page: 'thoughts' }, '开放题', `${profile.thoughts.length} 条`)}
        {navLink({ page: 'deep' }, '深度履历', `${profile.deepNotes.length} 段`)}
        <p>设置</p>{navLink({ page: 'key' }, 'API key', savedKey ? '已保存' : '未填')}
        {navLink({ page: 'radar-settings' }, '新岗位设置', radar ? `查 ${checkedCompanies(radar).length} 家` : '')}
        {navLink({ page: 'backup' }, '备份', '')}
      </nav><p className="mg-local">数据仅存本机，自动保存</p>
    </div></aside>
    <div className="mg-main">
      <div aria-live="polite">{notice && <p role="status" className="mg-toast"><span>{notice}</span><button className="link" onClick={() => setNotice('')}>知道了</button></p>}{error && <p role="alert" className="error note">{error}</p>}</div>
      {(!savedKey || noResume) && <section className="setup" aria-label="开始使用清单"><h3>开始使用前，请完成两项设置</h3><ol>
        <li className={savedKey ? 'done' : ''}><i>{savedKey ? '✓' : '1'}</i><div><b>填 API key</b><p>用于识别简历、生成匹配度和回答。</p></div>{!savedKey && panel !== 'key' && <button type="button" className="sm" onClick={() => navigate({ page: 'key' })}>去填</button>}</li>
        <li className={noResume ? '' : 'done'}><i>{noResume ? '2' : '✓'}</i><div><b>导入简历</b><p>中文、英文至少导入一份，导入后自动识别内容。</p></div>{noResume && panel !== 'resume' && <button type="button" className="sm" onClick={() => navigate({ page: 'resume' })}>去导入</button>}</li>
      </ol></section>}
      <fieldset disabled={pending !== null} className="workspace"><legend className="sr-only">编辑个人资料</legend>
        {panel === 'resume' && <ResumePanel profile={profile} lang={lang} onLang={setLang} onChange={change} onField={updateField}
          hasApiKey={!!savedKey} progress={resumeProgress} splitError={splitErrors[lang]}
          changed={changedResume?.lang === lang} onKeep={() => setChangedResume(undefined)} onReread={() => run(rereadResume, 'splitting-resume')}
          onSplit={() => run(async () => {
            const resume = profile.resumes[lang];
            if (resume) await splitResume(resume);
          }, 'splitting-resume')}
          onPaste={text => run(() => importResume({ lang, text, origin: 'paste', warnings: [], importedAt: new Date().toISOString() }), 'splitting-resume')}
          onUpload={file => run(() => pickResume(file), 'reading-resume')} />}
        {panel === 'key' && <section aria-label="API key" className="key-panel"><header className="page-head"><h1>API key</h1><p className="mg-lead">用于调用 Claude 模型，仅保存在本机。</p></header><div className="paper settings-paper">
          {savedKey && !keyEditing ? <div className="key-saved"><output aria-label="已保存的 API key">{maskApiKey(savedKey)}</output><span className="saved">✓ 已保存</span><button type="button" className="secondary sm" onClick={() => setKeyEditing(true)}>更换 key</button><button type="button" className="secondary sm" onClick={() => run(async () => { await writeSettings({ apiKey: null }); setSavedKey(null); setKeyInput(''); setKeyEditing(false); setNotice('API key 已删除。'); })}>删除 key</button></div>
          : <form className="key-form" onSubmit={event => { event.preventDefault(); run(async () => {
            if (!isPlausibleApiKey(keyInput)) throw new Error('API key 格式不正确，请检查 sk-ant- 开头和完整内容。');
            const key = keyInput.trim(); await writeSettings({ apiKey: key }); setSavedKey(key); setKeyInput(''); setKeyEditing(false); setNotice('API key 已保存。');
          }); }}><label className="cell"><span>Claude API key</span><input aria-label="Claude API key" type="password" value={keyInput} autoComplete="off" spellCheck={false} onChange={event => setKeyInput(event.target.value)} placeholder="sk-ant-…" /></label><div className="btns"><button type="submit">保存 key</button>{savedKey && <button type="button" className="secondary" onClick={() => { setKeyInput(''); setKeyEditing(false); }}>取消更换</button>}</div></form>}
        </div></section>}
        {panel === 'form' && <FormInfoPanel value={profile.formInfo} onChange={formInfo => change({ ...profile, formInfo })} />}
        {panel === 'thoughts' && <ThoughtsPanel profile={profile} onChange={change} />}
        {panel === 'deep' && <DeepNotesPanel profile={profile} onChange={change} />}
        {panel === 'backup' && <BackupPanel onRestore={restore} />}
      </fieldset>
      {panel === 'radar' && <RadarPage radar={radar} onSaved={setRadar} run={radarRun} jobs={jobs} collect={radarCollect} onOpenJob={jobId => navigate({ page: 'job', jobId })} onSettings={() => navigate({ page: 'radar-settings' })} />}
      {panel === 'radar-settings' && <RadarSettingsPage radar={radar} onSaved={setRadar} />}
      {jobsPage && <JobsPage key={group ?? 'all'} jobs={jobs} loadError={jobError} group={group} selectedId={route.page === 'job' ? route.jobId : undefined} navigate={navigate} />}
    </div>
  </main>;
}
