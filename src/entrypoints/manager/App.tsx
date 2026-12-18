import { useEffect, useRef, useState } from 'react';
import { hasResume, managerHash, parseManagerHash, type ManagerRoute, type JobGroup, type Lang, type Profile, type EngineOptions, type EngineApi, type RadarData, type StoredData } from '../../contracts';
import { readProfile, readRadar, readSettings, watchRadar, watchSettings } from '../../storage';
import type { ScoreBatch } from '../../radar';
import { getEngine } from '../../storage/engine-client';
import { Icon, type IconName } from '../../ui/Icon';
import { Toasts, useToasts } from '../../ui/Toast';
import { useTheme } from '../../ui/theme';
import { MePage } from './MePage';
import { BoardPage } from './BoardPage';
import { JobsPage } from './JobsPage';
import { TailorPage } from './TailorPage';
import { InterviewPrepPage } from './InterviewPrepPage';
import { SettingsPage } from './SettingsPage';
import { SetupGuide } from './SetupGuide';
import { RadarPage } from './RadarPage';
import { realRadarCheck } from '../../storage/radar-run';
import { restoreManagerBackup, useManagerJobs } from './useManagerJobs';
import { useToday } from '../../ui/useToday';
import { useJobMatch } from './useJobMatch';
import { useProfile } from './useProfile';
import { useTailoring } from './useTailoring';
import { useInterviewPack } from './useInterviewPack';
import { useRadarCollect } from './useRadarCollect';
import { useRadarRun, type RadarCheck } from './useRadarRun';
import { errorText, useResumeImport, type PendingWork } from './useResumeImport';
import '../../styles/intoai.css';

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
/** 这个网址看的是哪种语言的资料。深度履历只在中文资料里 */
const langOf = (route: ManagerRoute | null): Lang | undefined => route?.page === 'resume' ? route.lang : route?.page === 'deep' ? 'zh' : undefined;
export function App({ engineFactory = getEngine, radarCheck = realRadarCheck, radarScore }: { engineFactory?: (opts: EngineOptions) => EngineApi; radarCheck?: RadarCheck; radarScore?: ScoreBatch }) {
  const [hashRoute, setHashRoute] = useState(() => parseManagerHash(window.location.hash));
  const [theme, setTheme] = useTheme();
  const [lang, setLang] = useState<Lang>(() => langOf(hashRoute) ?? 'zh');
  const { jobs, jobError } = useManagerJobs();
  // 日期变了整页重画，「新岗位」页的「今天」「明天起不再显示」跟着变
  const today = useToday();
  const jobMatch = useJobMatch(engineFactory);
  const radarCollect = useRadarCollect(jobMatch);
  const tailoring = useTailoring(engineFactory);
  const interviewPack = useInterviewPack(engineFactory);
  const [radar, setRadar] = useState<RadarData>();
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const { toasts, notify, close: closeToast, clearNotices } = useToasts();
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingWork | null>(null);
  const [busyLang, setBusyLang] = useState<Lang>();
  const { profile, change, load } = useProfile({ onEdit: clearNotices, onError: setError });
  const appliedHash = useRef(window.location.hash);
  // 雷达数据单独读，不挡着个人资料和其他页面；另一个主页面改了（不感兴趣、查询），这边也跟着变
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
  // 另一个主页面撤销了删除：这一页在岗位删掉期间生成好的修改建议、题库也补回去，不用再花一次钱
  useEffect(() => { for (const job of jobs ?? []) { void tailoring.recover(job.id).catch(() => {}); void interviewPack.recover(job.id).catch(() => {}); } }, [jobs]);
  // 另一个主页面保存、删除了 key，这边显示的跟着变
  useEffect(() => watchSettings(next => setSavedKey(next.apiKey)), []);
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      if (hash === appliedHash.current) return;
      appliedHash.current = hash;
      const route = parseManagerHash(hash);
      setHashRoute(route);
      setLang(now => langOf(route) ?? now);
      setError('');
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  const engine = (apiKey = '') => engineFactory({ apiKey });
  // 岗位雷达打分（任务单 09）：用本机现在的简历和网申字段
  const scoreWithEngine: ScoreBatch = async jobs => {
    // 每一批都读现在的 key：查询要跑好几分钟，中途删掉或换了 key，后面的批次不能还用旧的
    const { apiKey } = await readSettings();
    if (!apiKey) throw new Error('请先在「设置」里填写 Claude API key，再进行评分。');
    return engineFactory({ apiKey }).scoreRadarBatch({ jobs, profile: await readProfile() });
  };
  const radarRun = useRadarRun({ check: radarCheck, score: radarScore ?? scoreWithEngine, onSaved: setRadar });
  const resumeImport = useResumeImport({ lang, engine, change, setPending, setNotice: notify });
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
  /** 正在读取、识别的是哪一份。等的时候能切到另一种语言看，进度只显示在自己那一页 */
  const runResume = (work: () => Promise<void>) => { setBusyLang(lang); setError(''); clearNotices(); void work(); };
  /** 弹窗里填完：在本机现在的资料上改，不用打开弹窗时那份，别处这中间改的都留着 */
  const saveProfile = async (edit: (latest: Profile) => Profile) => change(edit(await readProfile()));
  /** 删掉的开放题、深度履历能撤销：放回本机现在的资料里，这中间改的都留着 */
  function removed(text: string, restoreTo: (latest: Profile) => Profile) {
    const undo = async () => { if (!await change(restoreTo(await readProfile()))) notify('撤销失败，请重试。', () => void undo()); };
    notify(text, () => void undo());
  }
  const resumeProgress = busyLang !== lang ? null : pending === 'reading-resume' ? '正在读取简历…' : pending === 'tidying-resume' ? '正在对照页面整理版面…'
    : pending === 'splitting-resume' ? '正在识别简历…' : null;
  const route: ManagerRoute = hashRoute ?? { page: 'board' };
  const panel = route.page;
  const section = SECTION_OF[panel];
  function navigate(next: ManagerRoute) {
    setHashRoute(next);
    setLang(now => langOf(next) ?? now);
    setError('');
    const hash = managerHash(next);
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    appliedHash.current = hash;
    window.scrollTo?.(0, 0);
  }
  /** 目录和分页都是真链接：能用新标签页打开；直接点就在这一页换 */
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
  const noResume = !hasResume(profile, 'zh') && !hasResume(profile, 'en');
  if (route.page === 'tailor') {
    const job = jobs?.find(item => item.id === route.jobId);
    return shell(job ? <TailorPage key={job.id} job={job} profile={profile} tailoring={tailoring} navigate={navigate} notify={notify} />
      : <section className="tailor"><button type="button" className="lnk back" onClick={() => navigate({ page: 'jobs' })}>‹ 我的投递</button>
        <p className={jobError ? 'fail' : 'sub'} role={jobError ? 'alert' : 'status'}>{jobError || (jobs ? '这个岗位已不存在。' : '正在读取投递记录…')}</p></section>);
  }
  const setup = <SetupGuide hasKey={!!savedKey} hasResume={!noResume} here={panel} navigate={navigate} />;
  if (section === 'board') return shell(<>
    {error && <p role="alert" className="fail">{error}</p>}
    {setup}
    <BoardPage jobs={jobs} loadError={jobError} radar={radar} today={today} navigate={navigate} notify={notify} />
  </>);
  if (section === 'jobs') return shell(<>
    {error && <p role="alert" className="fail">{error}</p>}
    {setup}
    <JobsPage jobs={jobs} loadError={jobError} group={route.page === 'jobs' ? route.group : undefined} selectedId={route.page === 'job' ? route.jobId : undefined} match={jobMatch} today={today} onRestored={async id => { await Promise.all([jobMatch.recover(id), tailoring.recover(id), interviewPack.recover(id)]); }} navigate={navigate} notify={notify} />
  </>);
  if (section === 'radar') return shell(<>
    {error && <p role="alert" className="fail">{error}</p>}
    {setup}
    <RadarPage radar={radar} onSaved={setRadar} run={radarRun} jobs={jobs} collect={radarCollect} openId={route.page === 'radar' ? route.radarId : undefined} navigate={navigate} />
  </>);
  if (section === 'settings') return shell(<>
    {error && <p role="alert" className="fail">{error}</p>}
    {setup}
    <SettingsPage page={panel} savedKey={savedKey} onKey={setSavedKey} radar={radar} onRadar={setRadar} theme={theme} onTheme={setTheme} onRestore={restore} resumeBusy={pending !== null && pending !== 'settings'} notify={notify} />
  </>);
  if (section === 'me') return shell(<>
    {setup}
    <MePage key={lang} error={error} navigate={navigate} route={route} lang={lang} profile={profile} save={saveProfile} link={link} busy={pending !== null} onRemoved={removed}
      progress={resumeProgress} problem={resumeImport.problems[lang]} review={resumeImport.review} onReview={resumeImport.confirm} onReviewCancel={resumeImport.cancel}
      actions={{ upload: file => runResume(() => resumeImport.upload(file)), paste: text => runResume(() => resumeImport.paste(text)), reread: () => runResume(resumeImport.reread), swapOnly: file => runResume(() => resumeImport.swapOnly(file)) }} />
  </>);
  return shell(<>
    {error && <p role="alert" className="fail">{error}</p>}
    {setup}
    <InterviewPrepPage jobs={jobs} loadError={jobError} jobId={route.page === 'prep' ? route.jobId : undefined} generator={interviewPack} navigate={navigate} notify={notify} />
  </>);
}
