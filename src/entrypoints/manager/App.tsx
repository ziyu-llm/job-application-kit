import { useEffect, useRef, useState } from 'react';
import { managerHash, parseManagerHash, type ManagerRoute, type JobGroup, type Lang, type ProfileField, type EngineOptions, type EngineApi, type RadarData, type StoredData } from '../../contracts';
import { readProfile, readRadar, readSettings, watchRadar } from '../../storage';
import type { ScoreBatch } from '../../radar';
import { getEngine } from '../../storage/engine-client';
import { Icon, type IconName } from '../../ui/Icon';
import { Toasts, useToasts } from '../../ui/Toast';
import { useTheme } from '../../ui/theme';
import { FormInfoPanel } from './FormInfoPanel';
import { ThoughtsPanel, DeepNotesPanel } from './ProfilePanels';
import { ResumePanel } from './ResumePanel';
import { BoardPage } from './BoardPage';
import { JobsPage } from './JobsPage';
import { KeyPanel } from './KeyPanel';
import { TailorPage } from './TailorPage';
import { InterviewPrepPage } from './InterviewPrepPage';
import { PrepHome } from './PrepHome';
import { BackupPanel } from './BackupPanel';
import { RadarPage, realRadarCheck } from './RadarPage';
import { RadarSettingsPage } from './RadarSettingsPage';
import { restoreManagerBackup, useManagerJobs } from './useManagerJobs';
import { useToday } from '../sidepanel/useToday';
import { useJobMatch } from './useJobMatch';
import { useProfile } from './useProfile';
import { useRadarCollect } from './useRadarCollect';
import { useRadarRun, type RadarCheck } from './useRadarRun';
import { errorText, useResumeImport, type PendingWork } from './useResumeImport';
import '../../styles/theme.css';
import '../../styles/intoai.css';
import './old.css';

type Section = 'board' | 'radar' | 'jobs' | 'me' | 'prep' | 'settings';
const SECTION_OF: Record<ManagerRoute['page'], Section> = {
  board: 'board', radar: 'radar', jobs: 'jobs', job: 'jobs', tailor: 'jobs', prep: 'prep',
  resume: 'me', form: 'me', thoughts: 'me', deep: 'me', key: 'settings', 'radar-settings': 'settings', backup: 'settings',
};
const NAV: { section: Section; icon: IconName; label: string; to: ManagerRoute }[] = [
  { section: 'board', icon: 'board', label: '看板', to: { page: 'board' } },
  { section: 'radar', icon: 'radar', label: '新岗位', to: { page: 'radar' } },
  { section: 'jobs', icon: 'jobs', label: '我的投递', to: { page: 'jobs' } },
  { section: 'me', icon: 'me', label: '我的资料', to: { page: 'resume' } },
  { section: 'prep', icon: 'prep', label: '面试准备', to: { page: 'prep' } },
  { section: 'settings', icon: 'settings', label: '设置', to: { page: 'key' } },
];
/** 合并成一页之前（05、06）先用一排小标签切换 */
const TABS: Partial<Record<Section, { label: string; to: ManagerRoute }[]>> = {
  me: [{ label: '简历', to: { page: 'resume' } }, { label: '网申常用资料', to: { page: 'form' } }, { label: '开放题', to: { page: 'thoughts' } }, { label: '深度履历', to: { page: 'deep' } }],
  settings: [{ label: 'API key', to: { page: 'key' } }, { label: '新岗位设置', to: { page: 'radar-settings' } }, { label: '备份', to: { page: 'backup' } }],
};

export function App({ engineFactory = getEngine, radarCheck = realRadarCheck, radarScore }: { engineFactory?: (opts: EngineOptions) => EngineApi; radarCheck?: RadarCheck; radarScore?: ScoreBatch }) {
  const [hashRoute, setHashRoute] = useState(() => parseManagerHash(window.location.hash));
  const [theme, setTheme] = useTheme();
  const [lang, setLang] = useState<Lang>(() => (hashRoute?.page === 'resume' && hashRoute.lang) || 'zh');
  const { jobs, jobError } = useManagerJobs();
  // 日期变了整页重画，「新岗位」页的「今天」「明天起不再显示」跟着变
  const today = useToday();
  const radarCollect = useRadarCollect(engineFactory);
  const jobMatch = useJobMatch(engineFactory);
  const [radar, setRadar] = useState<RadarData>();
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const { toasts, notify, close: closeToast, clearNotices } = useToasts();
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingWork | null>(null);
  const { profile, change, load } = useProfile({ onEdit: clearNotices, onError: setError });
  const appliedHash = useRef(window.location.hash);
  // 雷达数据单独读，不挡着个人资料和其他页面；另一个管理页改了（不感兴趣、查询），这边也跟着变
  useEffect(() => {
    let active = true; let changed = false;
    const stop = watchRadar(next => { changed = true; if (active) setRadar(next); });
    readRadar().then(r => { if (active && !changed) setRadar(r); }).catch(() => { if (active) setError('新岗位读取失败，请重新打开主页面。'); });
    return () => { active = false; stop(); };
  }, []);
  useEffect(() => { let active = true;
    Promise.all([readProfile(), readSettings()]).then(([p, s]) => {
      if (!active) return;
      load(p); setSavedKey(s.apiKey);
    }).catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      if (hash === appliedHash.current) return;
      appliedHash.current = hash;
      const route = parseManagerHash(hash);
      setHashRoute(route);
      if (route?.page === 'resume' && route.lang) setLang(route.lang);
      setError('');
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  async function run(work: () => Promise<void>, task: PendingWork = 'settings') {
    setPending(task); setError(''); clearNotices();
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
  const resumeImport = useResumeImport({ lang, savedKey, engine, change, setPending, setNotice: notify });
  async function restore(data: StoredData) {
    setPending('settings'); clearNotices(); setError('');
    try {
      const restored = await restoreManagerBackup(data);
      load(restored);
      setRadar(await readRadar());
      resumeImport.reset();
    } finally {
      setPending(null);
    }
  }
  const resumeProgress = pending === 'reading-resume' ? '正在读取简历…'
    : pending === 'splitting-resume' ? '正在识别简历…' : null;
  const route: ManagerRoute = hashRoute ?? { page: 'board' };
  const panel = route.page;
  const section = SECTION_OF[panel];
  function navigate(next: ManagerRoute) {
    setHashRoute(next);
    setError('');
    const hash = managerHash(next);
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    appliedHash.current = hash;
    window.scrollTo?.(0, 0);
  }
  /** 目录和小标签都是真链接：能用新标签页打开；直接点就在这一页换 */
  const link = (to: ManagerRoute) => ({ href: managerHash(to), onClick: (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault(); navigate(to);
  } });
  const shell = (content: React.ReactNode) => <>
    <nav className="nav" aria-label="目录">
      <a className="brand" {...link({ page: 'board' })} aria-label="IntoAI"><b>IntoAI</b><small>AI 岗位搜索、投递与面试准备</small></a>
      {NAV.map(item => <a key={item.section} className={`it${item.section === 'settings' ? ' bot' : ''}`} {...link(item.to)} title={item.label} aria-label={item.label} aria-current={section === item.section ? 'page' : undefined}><Icon name={item.icon} /><span>{item.label}</span></a>)}
      <button type="button" className="it" title={theme === 'dark' ? '浅色模式' : '深色模式'} aria-label={theme === 'dark' ? '浅色模式' : '深色模式'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'light' : 'dark'} /><span>{theme === 'dark' ? '浅色模式' : '深色模式'}</span></button>
    </nav>
    <main className="page" data-panel={panel}>{content}</main>
    <Toasts toasts={toasts} onClose={closeToast} />
  </>;
  if (!profile) return shell(<p className={error ? 'fail' : 'sub'} role={error ? 'alert' : 'status'}>{error || '正在读取本机资料…'}</p>);
  const noResume = !profile.resumes.zh && !profile.resumes.en;
  function updateField(field: ProfileField, patch: Partial<ProfileField>) {
    const nextField = { ...field, ...patch, ...(patch.value !== undefined ? { userEdited: true } : {}) };
    const fields = profile!.fields;
    if (fields.some(item => item.id === field.id)) change({ ...profile!, fields: fields.map(item => item.id === field.id ? nextField : item) });
    else if (nextField.value.trim()) change({ ...profile!, fields: [...fields, nextField] });
  }
  if ((route.page === 'tailor' || route.page === 'prep') && route.jobId) {
    const job = jobs?.find(item => item.id === route.jobId);
    const Page = route.page === 'prep' ? InterviewPrepPage : TailorPage;
    return shell(<div className="old">{job ? <Page key={job.id} job={job} profile={profile} engineFactory={engineFactory} onBack={() => navigate({ page: 'job', jobId: job.id })} />
      : <section className="tailor-page"><button className="link back-link" onClick={() => navigate({ page: 'jobs' })}>‹ 我的投递</button><p role={jobError ? 'alert' : 'status'}>{jobError || (jobs ? '这个岗位已不存在。' : '正在读取投递记录…')}</p></section>}</div>);
  }
  const setup = (!savedKey || noResume) && <section className="setup" aria-label="开始使用清单"><h3>开始使用前，请完成两项设置</h3><ol>
        <li className={savedKey ? 'done' : ''}><i>{savedKey ? '✓' : '1'}</i><div><b>填 API key</b><p>用于识别简历、生成匹配度和回答。</p></div>{!savedKey && panel !== 'key' && <button type="button" className="sm" onClick={() => navigate({ page: 'key' })}>去填</button>}</li>
        <li className={noResume ? '' : 'done'}><i>{noResume ? '2' : '✓'}</i><div><b>导入简历</b><p>中文、英文至少导入一份，导入后自动识别内容。</p></div>{noResume && panel !== 'resume' && <button type="button" className="sm" onClick={() => navigate({ page: 'resume' })}>去导入</button>}</li>
      </ol></section>;
  if (section === 'board') return shell(<>
    {error && <p role="alert" className="fail">{error}</p>}
    {setup && <div className="old">{setup}</div>}
    <BoardPage jobs={jobs} loadError={jobError} radar={radar} profile={profile} today={today} navigate={navigate} notify={notify} />
  </>);
  if (section === 'jobs') return shell(<>
    {error && <p role="alert" className="fail">{error}</p>}
    {setup && <div className="old">{setup}</div>}
    <JobsPage jobs={jobs} loadError={jobError} group={route.page === 'jobs' ? route.group : undefined} selectedId={route.page === 'job' ? route.jobId : undefined} match={jobMatch} navigate={navigate} notify={notify} />
  </>);
  const tabs = TABS[section];
  return shell(<div className="old">
      {tabs && <div className="tabs-old"><div className="seg-old" role="group" aria-label={section === 'me' ? '我的资料' : '设置'}>{tabs.map(tab => <a key={tab.label} {...link(tab.to)} aria-label={tab.label} aria-current={panel === tab.to.page ? 'page' : undefined}>{tab.label}</a>)}</div></div>}
      {error && <p role="alert" className="error note">{error}</p>}
      {setup}
      <fieldset disabled={pending !== null} className="workspace"><legend className="sr-only">编辑个人资料</legend>
        {panel === 'resume' && <ResumePanel profile={profile} lang={lang} onLang={setLang} onChange={change} onField={updateField}
          hasApiKey={!!savedKey} progress={resumeProgress} splitError={resumeImport.splitErrors[lang]}
          changed={resumeImport.changedResume?.lang === lang} onKeep={resumeImport.keepOld} onReread={() => run(resumeImport.rereadResume, 'splitting-resume')}
          onSplit={() => run(async () => {
            const resume = profile.resumes[lang];
            if (resume) await resumeImport.splitResume(resume);
          }, 'splitting-resume')}
          onPaste={text => run(() => resumeImport.importResume({ lang, text, origin: 'paste', warnings: [], importedAt: new Date().toISOString() }), 'splitting-resume')}
          onUpload={file => run(() => resumeImport.pickResume(file), 'reading-resume')} />}
        {panel === 'key' && <KeyPanel savedKey={savedKey} onSaved={setSavedKey} run={run} setNotice={notify} />}
        {panel === 'form' && <FormInfoPanel value={profile.formInfo} onChange={formInfo => change({ ...profile, formInfo })} />}
        {panel === 'thoughts' && <ThoughtsPanel profile={profile} onChange={change} />}
        {panel === 'deep' && <DeepNotesPanel profile={profile} onChange={change} />}
        {panel === 'backup' && <BackupPanel onRestore={restore} />}
      </fieldset>
      {section === 'settings' && <p className="caption">数据仅存本机，自动保存</p>}
      {panel === 'radar' && <RadarPage radar={radar} onSaved={setRadar} run={radarRun} jobs={jobs} collect={radarCollect} onOpenJob={jobId => navigate({ page: 'job', jobId })} onSettings={() => navigate({ page: 'radar-settings' })} />}
      {panel === 'radar-settings' && <RadarSettingsPage radar={radar} onSaved={setRadar} />}
      {panel === 'prep' && <PrepHome jobs={jobs} error={jobError} onOpen={jobId => navigate({ page: 'prep', jobId })} />}
  </div>);
}
