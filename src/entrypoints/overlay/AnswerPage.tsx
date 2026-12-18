// 一道开放题：生成、修改、填入网页。照原型 app.html 的 ?p=side&pg2=fill&foc=1
import { useEffect, useRef, useState } from 'react';
import { countByUnit, limitOverBy, openAnswerAsk, openAnswerBlanks, openAnswerBlocked, openAnswerHasExample, openAnswerHasWorld, openAnswerText, suggestFill, type AnswerAsk, type AnswerLimit, type FocusedField, type Job, type JobPageRead, type Lang, type OpenAnswer, type Profile } from '../../contracts';
import { updateJobs } from '../../storage';
import { answerTo, hasOwnWriting, withOpenAnswer, withoutOpenAnswer } from '../../storage/answers';
import { rememberApplyTab } from '../../storage/apply-tabs';
import { fixFor } from '../manager/problem';
import { useCollect, type PageSource } from './JobPage';
import type { OpenMain } from './Overlay';
import { ALERT, Back, Line, PEN, Status, TRASH, words } from './parts';
import { pickedOn, useMatch } from './usePageJob';
import type { RunState } from './useRuns';

export interface Asked { question: string; lang: Lang; limit: AnswerLimit | null }
export type Filled = { ok: boolean; error?: string };
export const unitName = (unit: AnswerLimit['unit']) => unit === 'words' ? '词' : '字';
export const limitText = (limit: AnswerLimit | null) => limit ? `限 ${limit.max} ${unitName(limit.unit)}` : '不限字数';
export const unitOf = (limit: AnswerLimit | null, lang: Lang) => limit?.unit ?? (lang === 'en' ? 'words' : 'chars');
/** 用户自己写好的，能用在这道题上的 */
export const ownWritings = (profile: Profile, { question, lang, limit }: Asked, job?: Job) => suggestFill({ url: '', fieldToken: '', label: question, placeholder: '', name: '', tag: 'textarea', inputType: null, maxLength: limit?.unit === 'chars' ? limit.max : null, options: null } satisfies FocusedField, { profile, lang, job }).filter(one => one.from === 'thought' && one.value.trim());

interface Props extends Asked {
  source: PageSource; read: JobPageRead | null; job?: Job; jobs: readonly Job[]; profile: Profile; state: RunState; openMain: OpenMain;
  run: (extra?: Pick<AnswerAsk, 'again' | 'dropOwn' | 'polish'>) => void;
  /** 这道题在网页上时才有：填进去；value 是框里现在的内容 */
  onPage?: { value: string; fill: (text: string) => Promise<Filled> };
  onBack: (notice?: string) => void;
}
export function AnswerPage({ question, lang, limit, source, read, job, jobs, profile, state, openMain, run, onPage, onBack }: Props) {
  const answer = answerTo(job, question, lang);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [filling, setFilling] = useState(false); const [deleted, setDeleted] = useState<OpenAnswer | null>(null);
  const own = ownWritings(profile, { question, lang, limit }, job);
  async function fill(text: string) {
    if (!onPage || filling) return;
    setFilling(true); setNotice(null);
    try {
      const result = await onPage.fill(text);
      if (result.ok) onBack('已填入网页'); else setNotice({ text: `${(result.error ?? '填入失败').replace(/。$/, '')}。请重试，或直接在网页上填写。`, bad: true });
    } finally { setFilling(false); }
  }
  async function remove() {
    // 撤销时要放回删掉那一刻的内容，包括刚改完的
    let gone = answer!;
    try { await updateJobs([job!.id], now => { gone = answerTo(now, question, lang) ?? gone; return withoutOpenAnswer(now, gone); }); setDeleted(gone); setNotice(null); } catch { setNotice({ text: '删除失败，请重试。', bad: true }); }
  }
  async function restore() {
    try { await updateJobs([job!.id], now => answerTo(now, question, lang) ? now : withOpenAnswer(now, { answer: deleted! })); setDeleted(null); } catch { setNotice({ text: '撤销失败，请重试。', bad: true }); }
  }
  const { fix, text } = state.problem ?? {};
  return <><Back onClick={() => onBack()} /><div className="pq">{question}</div>
    <div aria-live="polite">{notice && <p role="status" className={notice.bad ? 'warn note' : 'sub note'}>{notice.text}</p>}</div>
    {own.length > 0 && <div className="pgl own">{own.map(one => {
      const unit = unitOf(limit, one.otherLang ?? lang); const over = limitOverBy(one.value, limit);
      return <div className="pgr wrap cand" key={one.refId}><Line>{PEN}</Line><div><b title={one.value}>{one.value}</b><small>我写的开放题{one.otherLang && `，${one.otherLang === 'zh' ? '中文' : '英文'}`}，{countByUnit(one.value, unit)} {unitName(unit)}</small>{over > 0 && <small className="wn">超出 {over} {unitName(unit)}</small>}</div>
        {onPage && <button type="button" className="r" aria-label="填入我写的开放题" disabled={filling} onClick={() => void fill(one.value)}>填入</button>}</div>;
    })}</div>}
    {!job ? <NeedJob {...source} read={read} jobs={jobs} />
      : state.working ? <><div className="pan sk" aria-hidden="true"><i /><i style={{ width: '94%' }} /><i style={{ width: '97%' }} /><i style={{ width: '52%' }} /></div><div className="pam"><small role="status">正在生成回答</small></div></>
        : <>{text && <div className="wide"><Status icon={<Line className="ic bi wn">{ALERT}</Line>} title={fix === 'key' ? '填写 API key' : fix === 'resume' ? '导入简历' : answer ? '回答未更新' : '回答未生成'} note={text}>
          {!fix && !answer && <button type="button" className="btn stop" onClick={() => run()}>重试</button>}</Status></div>}
          {fix === 'key' && <a className="btn pri cta" {...openMain({ page: 'key' })}>前往设置</a>}
          {fix === 'resume' && <a className="btn pri cta" {...openMain({ page: 'resume', lang })}>去导入</a>}
          {text && !fix && fixFor(text) && <a className="btn cta" {...openMain(fixFor(text)!.to)}>{fixFor(text)!.label}</a>}
          {answer ? <Editor key={answer.id} answer={answer} job={job} limit={limit} filling={filling} pageValue={onPage?.value} onFill={onPage && (now => void fill(now))} onRemove={() => void remove()} run={run} />
            : <>{deleted && <p className="sub note">回答已删除 <button type="button" className="lnk" onClick={() => void restore()}>撤销</button></p>}
              {!text && <button type="button" className={`btn cta${own.length ? '' : ' pri'}`} onClick={() => { setDeleted(null); run(); }}>生成回答</button>}</>}</>}
  </>;
}

/** 隔多久存一次（毫秒） */
const SAVE_AFTER = 300;
/** 直接在回答上改，停下来就存 */
function Editor({ answer, job, limit, filling, pageValue, onFill, onRemove, run }: { answer: OpenAnswer; job: Job; limit: AnswerLimit | null; filling: boolean; pageValue?: string; onFill?: (text: string) => void; onRemove: () => void; run: Props['run'] }) {
  const stored = openAnswerText(answer);
  const [draft, setDraft] = useState<string | null>(null); const [error, setError] = useState(''); const [confirming, setConfirming] = useState(false);
  /** 正在写的、要告诉 AI 的情况 */
  const [note, setNote] = useState('');
  const text = draft ?? stored; const box = useRef<HTMLTextAreaElement>(null);
  /** 还没存下来的内容；存好了就是 null，离开时不会拿旧稿盖掉别处的修改 */
  const latest = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const change = (edit: (one: OpenAnswer) => OpenAnswer) => updateJobs([job.id], now => ({ ...now, openAnswers: now.openAnswers?.map(one => one.id === answer.id ? edit(one) : one) }));
  async function save() {
    clearTimeout(timer.current);
    const next = latest.current; if (next === null) return;
    // 改回和生成的一模一样，就不算改过
    latest.current = null;
    try { await change(({ userText: _old, ...one }) => next === openAnswerText(one) ? one : { ...one, userText: next }); setError(''); } catch { latest.current ??= next; setError('修改未保存，请重试。'); }
  }
  const flush = useRef(async () => {}); flush.current = save;
  useEffect(() => {
    const now = () => void flush.current();
    window.addEventListener('pagehide', now); return () => { window.removeEventListener('pagehide', now); now(); };
  }, []);
  // 没有没存的改动时，跟着存着的内容：别的窗口改了也看得到
  useEffect(() => { if (latest.current === null) setDraft(null); }, [stored]);
  // 有多少字就多高
  useEffect(() => { const area = box.current; if (!area) return; area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; }, [text]);

  const now: OpenAnswer = draft === null ? answer : { ...answer, userText: draft };
  const unit = unitOf(limit, answer.lang); const name = unitName(unit); const over = limitOverBy(text, limit);
  const blanks = openAnswerBlanks(now).length; const blocked = openAnswerBlocked(now); const ask = openAnswerAsk(now) ?? answer.ask;
  // 两边都空着不算已填入
  const onPageNow = !!text.trim() && pageValue !== undefined && pageValue.trim() === text.trim();
  async function again() {
    await flush.current();
    if (hasOwnWriting({ ...job, openAnswers: [now] }, answer.question, answer.lang)) setConfirming(true); else run({ again: true });
  }
  /** 把用户说的情况存进这道题，照着在现在这一版上重写。手改过的这一版交给模型当底稿，不用再确认 */
  async function polish() {
    const told = note.trim(); if (!told) return;
    await flush.current();
    try { await change(one => ({ ...one, notes: [...(one.notes ?? []), told] })); } catch { setError('补充未保存，请重试。'); return; }
    setNote(''); run({ again: true, polish: true, dropOwn: text });
  }
  return <>
    {!text.trim() ? <p className="warn note">你的资料里没有这道题要的内容。在下面告诉 AI 你的情况，或直接在框里写。</p>
      : <>{openAnswerHasExample(now) && <p className="warn note">这是参考答案：关于你的内容是示例，请改成你自己的情况再填入，或在下面告诉 AI。</p>}
        {openAnswerHasWorld(now) && <p className="warn note">关于公司的部分来自 AI 自己的知识，可能过时，请核对。</p>}</>}
    <textarea ref={box} className="pan" aria-label="回答" value={text} onChange={event => { latest.current = event.target.value; setDraft(event.target.value); setConfirming(false); clearTimeout(timer.current); timer.current = setTimeout(() => void save(), SAVE_AFTER); }} onBlur={() => void save()} />
    <div className="pam"><small className={over ? 'n wn' : 'n'}>{countByUnit(text, unit)}{limit ? ` / ${limit.max}` : ''} {name}{over > 0 && `，超出 ${over} ${name}`}{!over && answer.compressedFrom !== undefined && answer.userText === undefined && draft === null ? `，已从 ${answer.compressedFrom} ${name}压缩` : ''}</small>
      <span><button type="button" className="ib" aria-label="删除回答" title="删除" onClick={onRemove}><Line>{TRASH}</Line></button></span></div>
    {error && <p role="alert" className="fail">{error}</p>}
    {blanks > 0 && <p className="warn note">有 {blanks} 处【填：…】未补充，修改后才能填入。</p>}
    <div className="pad"><b>告诉 AI 你的情况</b><small>{ask || '说说你自己的经历和想法，AI 会照着改这段回答。'}</small>
      {!!answer.notes?.length && <ul className="told" aria-label="已告诉 AI">{answer.notes.map((one, i) => <li key={i}>{one}</li>)}</ul>}
      <textarea rows={2} aria-label="告诉 AI 你的情况" placeholder="比如你真实的经历、想法，中英文都可以" value={note} onChange={event => setNote(event.target.value)} />
      <button type="button" className="lnk" disabled={!note.trim()} onClick={() => void polish()}>按补充重新生成</button></div>
    {confirming ? <div ref={node => node?.scrollIntoView?.({ block: 'nearest' })}><p className="warn note" role="alert">重新生成会替换你修改过的内容。</p><div className="duo"><button type="button" className="btn" onClick={() => setConfirming(false)}>取消</button><button type="button" className="btn" onClick={() => { setConfirming(false); run({ again: true, dropOwn: text }); }}>确认重新生成</button></div></div>
      : <div className="duo"><button type="button" className="btn" onClick={() => void again()}>重新生成</button>
        {onFill && <button type="button" className="btn pri" disabled={blocked || filling || onPageNow} onClick={() => { void flush.current(); onFill(text); }}>{onPageNow ? '已填入' : pageValue?.trim() ? '替换网页内容' : '填入网页'}</button>}</div>}
  </>;
}

/** 回答要依据岗位描述写。这一步直接在浮窗里做完：收这一页的、粘贴，或者说明是已收进的哪个岗位 */
function NeedJob({ read, jobs, ...source }: PageSource & Pick<Props, 'read' | 'jobs'>) {
  const { saving, error, collect } = useCollect(source, useMatch(undefined));
  const [failed, setFailed] = useState('');
  const onPage = read?.jd ?? pickedOn(read);
  async function choose(id: string) {
    setFailed('');
    try { await updateJobs([id], now => ({ ...now, applyUrl: source.page.url })); await rememberApplyTab(id, source.tabId); } catch { setFailed('保存失败，请重试。'); }
  }
  return <><div className="stp"><b>先收进这个岗位</b><small>{onPage ? `回答依据岗位描述和简历生成。已读取 ${words(onPage)}` : '回答依据岗位描述和简历生成。此页没有岗位描述，请先到岗位页点「收进我的投递」，或选择已收进的岗位'}</small></div>
    {(error || failed) && <p role="alert" className="fail">{error || failed}</p>}
    {onPage && <button type="button" className="btn pri cta" disabled={saving} onClick={() => void collect()}>收进我的投递</button>}
    {jobs.length > 0 && <label className="pickj"><span className="sub">已收进过此岗位</span><select aria-label="选择已收进的岗位" value="" onChange={event => void choose(event.target.value)}><option value="" disabled>选择岗位</option>{jobs.map(job => <option key={job.id} value={job.id}>{[job.company, job.role].filter(Boolean).join('，') || '名称待填写'}</option>)}</select></label>}
  </>;
}
