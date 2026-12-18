// 网申页上的浮窗：点一下整页填好。照原型 app.html 的 ?p=side&pg2=fill
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { answerLimit, finalOf, FORM_INFO_LABELS, groupOf, JOB_GROUP_LABELS, jobFileFits, openAnswerText, resumeFileFor, sameTitle, staleContact, withApplyStarted, withFormDone, type AnswerAsk, type FormInfoKey, type Job, type JobPageRead, type Lang, type PageMessage } from '../../contracts';
import { readProfile, replaceResumeFile, saveResumeFile, updateJobs, watchProfile } from '../../storage';
import { answerKey, clearAnswerRun, readAnswerRuns, watchAnswerRuns } from '../../storage/answer-run';
import { answerTo } from '../../storage/answers';
import { fillSlot } from '../../storage/fill-tabs';
import type { PanelConnection } from './connection';
import type { FormQuestion, FormWatch } from './form-watch';
import { useAutofill, type FillRecord, type FillState } from './useAutofill';
import { AnswerPage, limitText, ownWritings, type Asked } from './AnswerPage';
import type { OpenMain } from './Overlay';
import { CollectRow, MatchRow } from './JobPage';
import { AGAIN, ALERT, DOC, Heading, hostOf, IMPORT, Line, PEN, Ring, Status } from './parts';
import type { FocusedBox } from './useFocused';
import { langOn, type Page } from './usePage';
import { useRuns, type RunState } from './useRuns';
import { useStored } from './useStored';

const NothingToFill = ({ children }: { children?: ReactNode }) => <Status icon={<Line className="ic bi">{DOC}</Line>} title="没有可自动填写的框" note="其余内容请在网页上填写">{children}</Status>;

const missingName = (key: FormInfoKey) => key === 'birthDate' ? '出生日期（年月日）' : FORM_INFO_LABELS[key].label;
/** 缺的东西多于这么多，合成一行 */
const ROWS = 2;
/** 缺一两项各占一行，多了合成一行，免得浮窗被提醒占满 */
function Lacking({ names, one, many, link }: { names: string[]; one: string; many: string; link: ReturnType<OpenMain> }) {
  const rows = names.length > ROWS ? [{ title: many.replace('N', String(names.length)), note: names.join('、'), wrap: true }] : names.map(name => ({ title: name, note: one, wrap: false }));
  return <>{rows.map(row => <div className={`pgr${row.wrap ? ' wrap' : ''}`} key={row.title}><Line>{ALERT}</Line><div title={row.title}><b>{row.title}</b><small>{row.note}</small></div><a className="r" aria-label={`去补充：${row.title}`} {...link}>去补充</a></div>)}</>;
}

interface Props { connection: PanelConnection; tabId: number; page: Page; form: FormWatch; /** 这一页上读到的岗位描述 */ read: JobPageRead | null; job?: Job; jobs: readonly Job[]; /** 用户在网页上点中的框 */ focused: FocusedBox | null; forget: () => void; openMain: OpenMain; onBusy: (busy: boolean) => void; skeleton: ReactNode }
type View = { kind: 'answer'; asked: Asked; token?: string } | null;
export function FillPage({ connection, tabId, page, form, read, job, jobs, focused, forget, openMain, onBusy, skeleton }: Props) {
  const lang = langOn(page, job);
  const memory = useMemo(() => fillSlot<FillRecord>(tabId), [tabId]);
  const { state, restored, start, stop, reset } = useAutofill({ connection, tabId, url: page.url, lang, job, look: form.look, memory });
  const [error, setError] = useState('');
  const [marked, setMarked] = useState(false);
  const busy = state.phase === 'filling';
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy]);
  const profile = useStored(readProfile, watchProfile).value;
  const runs = useRuns(readAnswerRuns, watchAnswerRuns);
  const [view, setView] = useState<View>(null); const [notice, setNotice] = useState('');
  const questions = form.look?.questions ?? [];
  // 点中开放题就打开那道题；点中别的框不打断
  const seen = useRef<FocusedBox | null>(null);
  useEffect(() => {
    if (!focused || busy || seen.current === focused) return;
    seen.current = focused; setNotice('');
    const asked = questions.find(one => one.frameId === focused.frameId && one.fieldToken === focused.field.questionToken);
    if (asked) setView({ kind: 'answer', asked: { question: asked.question, lang, limit: asked.limit }, token: asked.fieldToken });
  }, [focused, busy]);
  const keyOf = (asked: Pick<Asked, 'question' | 'lang'>) => job ? answerKey({ jobId: job.id, ...asked }) : '';
  const generate = (asked: Asked, extra?: Pick<AnswerAsk, 'again' | 'dropOwn' | 'polish'>) => { if (job) runs.ask(keyOf(asked), { type: 'ANSWER_RUN', ask: { jobId: job.id, ...asked, ...extra } }); };
  const back = (said = '') => { if (view?.kind === 'answer' && job && answerTo(job, view.asked.question, view.asked.lang)) void clearAnswerRun(keyOf(view.asked)); forget(); setView(null); setNotice(said); };
  function open(asked: Asked, start: boolean, token?: string) { setNotice(''); setView({ kind: 'answer', asked, token }); if (start) generate(asked); }
  // 刚填完时 form.look 还是填之前看的那一眼，先用填完那一刻看到的，免得列出已经填上的
  const atDone = useRef<FormWatch['look']>(null); const phase = useRef(state.phase);
  if (phase.current !== state.phase) { if (phase.current === 'filling' && state.phase === 'done') atDone.current = form.look; phase.current = state.phase; }
  const look = state.phase === 'done' && state.look && form.look === atDone.current ? state.look : form.look;
  if (!restored) return <>{skeleton}</>;

  const group = job && groupOf(job);
  const heading = <Heading title={job ? job.role || '岗位名待填写' : page.title || hostOf(page.url)} note={job ? `${job.company || '公司名待填写'}，${JOB_GROUP_LABELS[group!]}` : hostOf(page.url)} />;
  // 网申表和岗位描述在同一页时，没导入简历也能先收岗位
  const jobRow = !job ? <CollectRow connection={connection} tabId={tabId} page={page} read={read} /> : read?.jd && <MatchRow job={job} openMain={openMain} />;
  if (form.look?.noProfile) return <>{heading}<Status icon={<Line className="ic bi">{IMPORT}</Line>} title="导入简历" note="用于自动填写网申" /><a className="btn pri cta" {...openMain({ page: 'resume' })}>去导入</a><div className="pgl">{jobRow}</div></>;

  if (view && !busy && profile) {
    if (view.kind === 'answer') {
      // 网站重画以后框的编号会变，翻页时又可能沿用同一个框、换了题目，所以题目一定要对得上
      const same = questions.filter(one => sameTitle(one.question, view.asked.question)); const spot = same.find(one => one.fieldToken === view.token) ?? (same.length === 1 ? same[0] : undefined);
      const loose = !spot && !same.length && focused && sameTitle(focused.field.question ?? focused.field.label, view.asked.question) ? focused : null;
      const onPage = spot ? { value: spot.value, fill: (text: string) => connection.ask(tabId, spot.frameId, { type: 'ANSWER_FIELD', fieldToken: spot.fieldToken, question: spot.question, value: text }).then(asFilled) }
        : loose ? { value: '', fill: (text: string) => connection.fill(tabId, loose.frameId, loose.field.fieldToken, text) } : undefined;
      const old = answerTo(job, view.asked.question, view.asked.lang); const limit = spot?.limit ?? view.asked.limit ?? (old ? answerLimit(old) : null);
      return <AnswerPage key={view.asked.question} {...view.asked} lang={view.asked.lang} limit={limit} source={{ connection, tabId, page }} read={read} job={job} jobs={jobs} profile={profile} state={runs.of(keyOf(view.asked))} openMain={openMain} run={extra => generate({ ...view.asked, limit }, extra)} onPage={onPage} onBack={back} />;
    }
  }

  const nothing = state.phase === 'ready' && !form.look?.pending.length; const reading = form.settling || !form.look;
  const finished = state.phase === 'done' && !state.stopped;
  async function mark() {
    setError('');
    try { await updateJobs([job!.id], now => withFormDone(withApplyStarted(now))); setMarked(true); } catch { setError('保存失败，请重试。'); }
  }
  return <>{heading}
    <div aria-live="polite">{nothing ? reading ? <Status icon={<Ring percent={26} kind="spin" />} title="正在读取网页" note="加载完成后可自动填写" />
      : <NothingToFill />
      : <Progress state={state} blank={look?.blank ?? []} onStart={() => void start()} onStop={stop} />}</div>
    <div className="pgl">
      {finished && <Lacking names={state.missing.map(missingName)} one="资料中缺少此项" many="资料中缺少 N 项" link={openMain({ page: 'form' })} />}
      {finished && <Lacking names={state.noMonth} one="起止时间缺少月份" many="N 段经历的起止时间缺少月份" link={openMain(job && finalOf(job)?.doc.lang === lang ? { page: 'tailor', jobId: job.id } : { page: 'resume', lang })} />}
      <ResumeRow state={state} look={form.look} lang={lang} job={job} openMain={openMain} onPicked={() => { /* 刚才缺文件没传上的，回到能点的样子，再点一次补传。没有上传框的不动，提醒还在 */ if (state.phase === 'done' && state.resumeProblem) reset(); }} />
      {profile && questions.map(one => {
        const asked = { question: one.question, lang, limit: one.limit };
        return <QuestionRow key={`${one.frameId} ${one.fieldToken}`} one={one} job={job} lang={lang} own={ownWritings(profile, asked, job)[0]?.value} state={runs.of(keyOf(asked))} disabled={busy} onOpen={start => open(asked, start, one.fieldToken)} />;
      })}
      {jobRow}
    </div>
    <p role="status" className={notice ? 'sub moved' : 'sr-only'}>{notice}</p>
    {error && <p role="alert" className="fail">{error}</p>}
    {group === 'todo' && (finished || (nothing && !reading)) && <button type="button" className="btn cta" onClick={() => void mark()}>标记为已投递</button>}
    {marked && group === 'submitted' && <p role="status" className="sub moved">已移到「已投递」</p>}
  </>;
}

/** 题目太长时只留开头 */
const short = (name: string) => name.length > 40 ? `${name.slice(0, 38)}…` : name;
const asFilled = (answer: PageMessage | null) => answer?.type === 'FILL_RESULT' ? answer : { ok: false, error: '网页没有响应' };
/** 列表里的一道开放题。没有回答时点了就开始生成；写过、生成过的先打开看 */
function QuestionRow({ one, job, lang, own, state, disabled, onOpen }: { one: FormQuestion; job?: Job; lang: Lang; own?: string; state: RunState; disabled: boolean; onOpen: (start: boolean) => void }) {
  const answer = answerTo(job, one.question, lang); const there = one.value.trim();
  const placed = !!there && [own, answer && openAnswerText(answer)].some(text => text?.trim() === there);
  // 资料里没有、生成出来是空的：要用户自己答
  const empty = !!answer && !own && !openAnswerText(answer).trim();
  const label = state.working ? '查看' : placed ? '已填入' : empty ? '自己回答' : answer || own ? '查看回答' : '生成回答';
  const note = state.working ? '正在生成回答' : state.problem && !answer ? '回答未生成' : empty ? '资料里没有，需要你自己回答' : `开放题，${limitText(one.limit)}${there && !placed ? '，网页上已有内容' : ''}`;
  return <div className="pgr"><Line>{PEN}</Line><div title={one.question}><b>{one.question}</b><small className={state.problem && !answer && !state.working ? 'wn' : undefined} aria-live="polite">{note}</small></div>
    {!disabled && <button type="button" className={`r${placed ? ' done' : ''}`} aria-label={`${label}：${one.question}`} onClick={() => onOpen(!answer && !own && !state.working && !state.problem && !!job)}>{label}</button>}</div>;
}

function Progress({ state, blank, onStart, onStop }: { state: FillState; /** 必填还空着的 */ blank: string[]; onStart: () => void; onStop: () => void }) {
  const warn = <Line className="ic bi wn">{ALERT}</Line>;
  if (state.phase === 'ready') return <button type="button" className="btn pri cta" onClick={onStart}>自动填写这一页</button>;
  if (state.phase === 'filling') return <Status icon={<Ring percent={state.percent} />} title="正在填写" note={state.label || '正在读取网页'}><button type="button" className="btn stop" onClick={onStop}>停止</button></Status>;
  if (state.phase === 'failed') return <Status icon={warn} title="填写中断" note={state.message}><button type="button" className="btn stop" onClick={onStart}>重试</button></Status>;
  if (state.stopped) return <Status icon={warn} title="已停止" note="已填好的内容会保留"><button type="button" className="btn stop" onClick={onStart}>继续</button></Status>;
  const again = <button type="button" className="ib" aria-label="再填一次" title="再填一次" onClick={onStart}><Line>{AGAIN}</Line></button>;
  if (state.filled && blank.length) return <Status icon={warn} title={`还有 ${blank.length} 个必填项未填`} note={blank.map(short).join('、')}>{again}</Status>;
  return state.filled ? <Status icon={<Ring percent={100} kind="ok" />} title="已填好" note="请检查后再提交">{again}</Status>
    : <NothingToFill>{again}</NothingToFill>;
}

/** 要上传的简历：看是哪一份，能换。收过的岗位换的只用在这个岗位，没收过的换的是资料里的那份 */
function ResumeRow({ state, look, lang: pageLang, job: pageJob, openMain, onPicked }: { state: FillState; look: FormWatch['look']; lang: Lang; job?: Job; openMain: OpenMain; onPicked: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const profile = useStored(readProfile, watchProfile).value;
  const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [changed, setChanged] = useState(false);
  if (!profile) return null;
  const done = state.phase === 'done' ? state : null;
  const lang = done?.resumeLang ?? look?.resumeLang ?? pageLang;
  const language = lang === 'zh' ? '中文简历' : '英文简历';
  const problem = done?.resumeProblem ?? (state.phase === 'ready' ? look?.resumeProblem : undefined);
  // 上传框写明了要哪种语言时，岗位专用的那份用不上，看和换的都是资料里的；定稿正好是那种语言的除外
  const job = pageJob && jobFileFits(pageJob, lang, look?.langSlot ? lang : null) ? pageJob : undefined; const final = job && finalOf(job);
  const own = resumeFileFor({ profile, lang, job });
  // 两个框各传了一份、这里对不上是哪份时，显示真传上去的；自己刚换过的除外
  const file = done?.uploaded && !changed && !done.uploaded.some(one => one.id === own?.id) ? done.uploaded[0]! : own;
  if (!file && !profile.resumes[lang]) return <div className="pgr"><Line>{DOC}</Line><div><b>{language}</b><small>尚未导入，无法上传</small></div><a className="r" aria-label={`去导入${language}`} {...openMain({ page: 'resume', lang })}>去导入</a></div>;
  async function run(work: () => Promise<unknown>) {
    setSaving(true); setError('');
    try { await work(); setChanged(true); onPicked(); } catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试。'); } finally { setSaving(false); }
  }
  // 资料里还没有文件：存成默认的，以后都用它
  const pick = (picked: File) => run(async () => {
    if (job && file) { const resumeFile = await saveResumeFile(picked); await updateJobs([job.id], now => ({ ...now, resumeFile })); }
    else if (!await replaceResumeFile(lang, picked)) throw new Error('请先在主页面导入这份简历。');
  });
  const [note, warn] = done?.uploaded ? done.uploaded.some(one => one.id === file?.id) ? ['已上传', false] : ['网页上仍是更换前的文件，请手动替换', true]
    : problem === 'format' ? ['网站不接受此格式，请更换', true] : problem === 'failed' ? ['未确认上传成功，请检查上传框', true]
      : !file ? ['尚未选择文件', true] : final ? ['此岗位的定稿', false] : job?.resumeFile ? ['仅用于此岗位', false] : [changed && !job ? `${language}，之后的网申都使用这份` : language, false];
  const title = file?.name ?? language;
  // 已经传上去的就不提醒了
  const oldContact = final && !done?.uploaded ? staleContact(profile, job).map(key => key === 'phone' ? '电话' : '邮箱').join('和') : '';
  return <>{oldContact && <div className="pgr wrap"><Line>{ALERT}</Line><div><b>定稿上仍是旧{oldContact}</b><small>仍可上传，网页上将填写新的{oldContact}</small></div><a className="r" aria-label={`更新定稿上的${oldContact}`} {...openMain({ page: 'tailor', jobId: job!.id })}>去更新</a></div>}<div className={`pgr${warn || error ? ' wrap' : ''}`}><Line>{DOC}</Line><div title={title}><b>{title}</b><small className={warn ? 'wn' : undefined}>{note}</small>{error && <small role="alert" className="bad">{error}</small>}</div>
    {/* 用 showPicker 打开：代码里的 click() 不算真人点的，会被防骗点击拦下（guard.ts） */}
    <input ref={picker} hidden type="file" accept=".pdf,.docx,.doc" aria-label={`选择网申上传的${language}`} onChange={event => { const picked = event.target.files?.[0]; event.target.value = ''; if (picked) void pick(picked); }} />
    {state.phase !== 'filling' && <>{job?.resumeFile && !done?.uploaded && <button type="button" className="r" disabled={saving} onClick={() => void run(() => updateJobs([job!.id], ({ resumeFile: _removed, ...now }) => now))}>恢复默认</button>}
      <button type="button" className="r" aria-label={`${file ? '更换' : '选择'}简历文件`} disabled={saving} onClick={() => picker.current?.showPicker()}>{file ? '更换' : '选择'}</button></>}</div></>;
}
