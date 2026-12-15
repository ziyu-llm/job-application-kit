import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { FORM_INFO_KEYS, FORM_INFO_LABELS, MissingResumeError, STORAGE_KEYS, suggestFill, fillMissingMessage, fillTargetLabel, matchCandidateOption, openAnswerBlocked, openAnswerText, limitFromField, limitOverBy, countByUnit, thoughtCandidate, parseLimitText, withTailoredText, type AnswerLimit, type FillCandidate, type FillTargetKey, type Job, type EngineApi, type EngineOptions, type Lang, type OpenAnswer, type Profile } from '../../contracts';
import { readProfile, readSettings } from '../../storage';
import { getEngine } from '../../storage/engine-client';
import { hasOwnWriting, withOpenAnswer, withoutOpenAnswer } from './apply-model';
import { AnswerCard } from './AnswerCard';
import type { FocusedTarget, PanelConnection } from './connection';
import './fill.css';

export function allFillCandidates(profile: Profile, lang: Lang, job?: Job): FillCandidate[] {
  const candidates: FillCandidate[] = [
    ...profile.fields.filter(f => f.value.trim()).map(f => ({ label: `${fillTargetLabel(`${f.section}.${f.key}` as FillTargetKey)} · 第 ${f.index + 1} 条`, value: f.value, from: 'field' as const, refId: f.id, blocked: false, ...(f.lang !== lang && f.lang !== 'shared' ? { otherLang: f.lang } : {}) })),
    ...FORM_INFO_KEYS.flatMap(key => { const value = profile.formInfo?.[key]?.trim(); return value ? [{ label: FORM_INFO_LABELS[key].label, value, from: 'form' as const, refId: key, blocked: false }] : []; }),
    ...profile.thoughts.filter(t => t.text.trim()).map(t => { const c = thoughtCandidate(t, lang); return { ...c, label: `我写的开放题：${c.label}` }; }),
    ...(job?.openAnswers ?? []).map(a => ({ label: `开放题：${a.question}`, value: openAnswerText(a), from: 'answer' as const, refId: a.id, blocked: openAnswerBlocked(a), ...(a.lang !== lang ? { otherLang: a.lang } : {}) })),
  ];
  return candidates.sort((a, b) => Number(!!a.otherLang) - Number(!!b.otherLang));
}
const candidateKey = (c: FillCandidate) => `${c.from}:${c.refId}`;
function candidateDetail(c: FillCandidate, profile: Profile | undefined, lang: Lang): string {
  if (c.from !== 'field' || !profile) return '';
  const field = profile.fields.find(f => f.id === c.refId);
  if (!field || !['education', 'experience', 'project'].includes(field.section)) return '';
  const detailLang = field.lang === 'shared' ? lang : field.lang;
  const siblings = profile.fields.filter(f => f.section === field.section && f.index === field.index && (f.lang === detailLang || f.lang === 'shared'));
  const value = (key: string) => (siblings.find(f => f.key === key && f.lang === detailLang) ?? siblings.find(f => f.key === key))?.value.trim() ?? '';
  const description = (field.section === 'education' ? [value('major'), value('degree')] : [value(field.section === 'experience' ? 'title' : 'role')]).filter(Boolean).join(' ');
  const period = [value('start'), value('end')].filter(Boolean).join(' – ');
  return [description, period].filter(Boolean).join('，');
}
export function FillAssistant({ target, connection, lang, job, onSave, engineFactory = getEngine, onFilled, onBusyChange, brief = false }: {
  target: FocusedTarget | null; connection: PanelConnection; lang: Lang; job?: Job;
  onSave?: (update: (job: Job) => Job) => Promise<void>; engineFactory?: (options: EngineOptions) => EngineApi;
  onFilled?: (target: FocusedTarget) => void; onBusyChange?: (busy: boolean) => void;
  /** 首页用：只在一个框对得上好几项、要你挑的时候出现，没有别的按钮 */
  brief?: boolean;
}) {
  const currentTarget = useRef(target); currentTarget.current = target;
  const [profile, setProfile] = useState<Profile>(); const [search, setSearch] = useState(''); const [browse, setBrowse] = useState(false);
  const [notice, setNotice] = useState(''); const [noticeKind, setNoticeKind] = useState<'ok' | 'warn'>('ok');
  const [failed, setFailed] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false); const [questionDraft, setQuestionDraft] = useState('');
  useEffect(() => {
    let active = true; let version = 0;
    const load = () => { const request = ++version; void readProfile().then(p => { if (active && version === request) setProfile(p); }).catch(() => { if (active) { setNotice('个人资料读取失败，请重新打开侧边栏。'); setNoticeKind('warn'); } }); };
    const listener = (changes: Record<string, unknown>, area: string) => { if (area === 'local' && STORAGE_KEYS.profile.slice('local:'.length) in changes) load(); };
    browser.storage.onChanged.addListener(listener); load();
    return () => { active = false; browser.storage.onChanged.removeListener(listener); };
  }, []);
  useEffect(() => { setSearch(''); setBrowse(false); setNotice(''); setFailed([]); setAdding(false); }, [target]);
  async function run(work: () => Promise<void>): Promise<boolean> {
    setBusy(true); onBusyChange?.(true); setNotice('');
    try { await work(); return true; } catch (e) { if (currentTarget.current === target) { setNotice(e instanceof Error ? e.message : '操作失败，请重试。'); setNoticeKind('warn'); } return false; } finally { setBusy(false); onBusyChange?.(false); }
  }
  async function generate(question: string, limit: AnswerLimit | null, manual = false) {
    if (!job || !onSave) return;
    await run(async () => {
      if (hasOwnWriting(job, question, lang)) throw new Error('这道题已有回答，里面有你自己写的内容，重新生成会丢掉。确定要重写，请先在「已生成的回答」里删除原来那条。');
      const [p, settings] = await Promise.all([readProfile(), readSettings()]); setProfile(p);
      if (!p.resumes[lang]) throw new MissingResumeError(lang);
      if (!settings.apiKey) throw new Error('请先在主页面填写 API key。');
      const result = await engineFactory({ apiKey: settings.apiKey }).buildOpenAnswer({ jd: job.jd, profile: p, lang, question: question.trim(), limit });
      await onSave(current => withOpenAnswer(current, result));
      if (manual) { setAdding(false); setQuestionDraft(''); }
      if (currentTarget.current === target) { setNotice('回答已保存'); setNoticeKind('ok'); }
    });
  }
  async function copy(c: FillCandidate) {
    if (c.blocked) return;
    try { await navigator.clipboard.writeText(c.value); setNotice('已复制'); setNoticeKind('ok'); } catch { setNotice('复制失败，请选中文字后手动复制。'); setNoticeKind('warn'); }
  }
  async function fill(c: FillCandidate) {
    if (c.blocked || !target) return;
    let value = c.value;
    if (target.field.tag === 'select') {
      const option = matchCandidateOption(target.field.options ?? [], c);
      if (option === null) { setFailed(prev => [...new Set([...prev, candidateKey(c)])]); setNotice('下拉框中没有匹配的选项，请手动选择。'); setNoticeKind('warn'); return; }
      value = option;
    }
    setBusy(true); onBusyChange?.(true); setNotice('');
    try {
      const result = await connection.fill(target.tabId, target.frameId, target.field.fieldToken, value);
      if (result.ok) onFilled?.(target);
      if (currentTarget.current !== target) return;
      setNoticeKind(result.ok ? 'ok' : 'warn');
      if (!result.ok) setFailed(prev => [...new Set([...prev, candidateKey(c)])]);
      setNotice(result.ok ? '已填入' : `${result.error || '填入失败，请手动粘贴。'} 可用「复制」按钮复制内容。`);
    } catch {
      if (currentTarget.current === target) { setFailed(prev => [...new Set([...prev, candidateKey(c)])]); setNotice('填入失败，请用「复制」按钮复制后手动粘贴。'); setNoticeKind('warn'); }
    } finally { setBusy(false); onBusyChange?.(false); }
  }
  if (!target) return <section className="paper fill-empty" aria-label="填写助手"><div className="wait-box" aria-hidden="true"><i /></div><p>点击投递页上的输入框，查看可填内容</p></section>;
  const field = target.field; const title = field.label || field.placeholder || field.name || '未命名输入框';
  const limit = limitFromField(field);
  const multi = field.tag === 'textarea' || field.tag === 'contenteditable'; const question = field.label.trim() || field.placeholder.trim() || field.name.trim();
  const matching = multi ? (job?.openAnswers ?? []).filter(a => a.question.trim() === question && a.lang === lang) : [];
  const suggestions = profile ? suggestFill(field, { profile, lang, job }).filter(c => c.from !== 'answer' && c.value.trim()) : [];
  const missingMessage = profile && !suggestions.length ? fillMissingMessage(field, { profile, lang, job }) : null;
  const searching = browse;
  const found = profile && searching ? withTailoredText(allFillCandidates(profile, lang, job), profile, job).filter(c => c.value.trim() && `${c.label} ${c.value} ${c.original ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())) : [];
  const candidate = (a: OpenAnswer): FillCandidate => ({ from: 'answer', refId: a.id, label: a.question, value: openAnswerText(a), blocked: openAnswerBlocked(a) });
  function row(c: FillCandidate) {
    const own = c.from === 'thought'; const unit = limit?.unit ?? (own && (c.otherLang ?? lang) === 'en' ? 'words' : 'chars'); const unitText = unit === 'words' ? '词' : '字';
    const detail = own ? `${countByUnit(c.value, unit)} ${unitText}${limit ? `，网申限 ${limit.max} ${unitText}` : ''}` : candidateDetail(c, profile, lang);
    const over = own ? limitOverBy(c.value, limit) : 0;
    return <article className="candidate-row" key={candidateKey(c)}><div className="candidate-main"><p className="cap">{c.label}{c.otherLang && <span className="candidate-language">{c.otherLang === 'zh' ? '中文' : '英文'}</span>}{c.tailored && <span className="candidate-language tailored">改过的句子</span>}</p><p className="candidate-value candidate-preview" title={c.value}>{c.value}</p>{detail && <p className="candidate-detail">{detail}</p>}{over > 0 && <p className="note warn">超出 {over} {unitText}，建议精简后再填入</p>}{c.derived && <p className="candidate-detail">由英文姓名拆分，请核对</p>}{c.blocked && <p className="error">回答里还有【填：…】没补</p>}</div><div className="candidate-buttons">{!failed.includes(candidateKey(c)) && <button disabled={c.blocked || busy} onClick={() => void fill(c)}>填入</button>}{(!brief || failed.includes(candidateKey(c))) && <button className="ghost" disabled={c.blocked || busy} onClick={() => void copy(c)}>复制</button>}</div></article>;
  }
  function answerCard(a: OpenAnswer, fillable: boolean, showQuestion = true) {
    if (!job) return null;
    return <AnswerCard key={a.id} answer={a} busy={busy} editable={!!onSave} showQuestion={showQuestion} fillable={fillable} failed={failed.includes(`answer:${a.id}`)} onFill={() => void fill(candidate(a))} onCopy={() => void copy(candidate(a))}
      onEdit={text => onSave ? run(() => onSave(current => ({ ...current, openAnswers: current.openAnswers?.map(old => old.id === a.id ? { ...old, userText: text } : old) }))) : Promise.resolve(false)}
      onAdd={text => onSave ? run(() => onSave(current => ({ ...current, openAnswers: current.openAnswers?.map(old => old.id === a.id ? { ...old, userAddition: text } : old) }))) : Promise.resolve(false)}
      onDelete={() => { if (onSave) void run(() => onSave(current => withoutOpenAnswer(current, a))); }} />;
  }
  if (brief) return suggestions.length < 2 ? null : <section className="fill-assistant" aria-label="填写助手"><div className="field-now"><p className="cap">当前输入框</p><h2>{title}</h2></div><div aria-live="polite">{notice && <p role="status" className={`note ${noticeKind}`}>{notice}</p>}</div>{suggestions.map(row)}</section>;
  const option = field.tag === 'select' && suggestions[0] ? matchCandidateOption(field.options ?? [], suggestions[0]) : null;
  return <section className="fill-assistant" aria-label="填写助手"><div className="field-now"><p className="cap">当前输入框<span className="kind">{field.tag === 'select' ? '下拉框' : multi ? '多行文本框' : '输入框'}</span></p><h2>{title}</h2></div>
    <div aria-live="polite">{notice && <p role="status" className={`note ${noticeKind}`}>{notice}</p>}{busy && <p role="status">正在处理…</p>}</div>
    {!profile ? <p>正在读取资料…</p> : <>
      {option && !notice && <p className="cap">匹配到选项「{option}」，点击「填入」即可选中。</p>}
      {suggestions.map(row)}
      {multi && <>{matching.map(a => answerCard(a, true, false))}{!matching.length && job && onSave && <div className="answer-generation"><p>这是一道开放题。{limit ? `限 ${limit.max} ${limit.unit === 'words' ? '词' : '字'}。` : ''}</p><button disabled={busy || !question} onClick={() => void generate(question, limit)}>为这道题生成回答</button></div>}</>}
      {!suggestions.length && !matching.length && (missingMessage || !multi) && <p className="cap">{missingMessage ?? '未识别该输入框，可在全部资料中查找。'}</p>}
      {searching ? <div className="fill-search"><h3>你的全部资料</h3><label>在全部资料里找<input type="search" placeholder="在全部资料里找，例如：邮箱、GPA" value={search} onChange={e => setSearch(e.target.value)} /></label><div>{found.map(row)}{!found.length && <p className="cap">没有匹配的资料。</p>}</div></div> : <button className="link browse-all" disabled={busy} onClick={() => setBrowse(true)}>在全部资料中查找</button>}
      {job && onSave && <div className="manual-questions">{adding ? <div className="add-question"><label>题目<textarea value={questionDraft} placeholder="把网申页上的题目粘贴到这里" onChange={e => setQuestionDraft(e.target.value)} /></label><div className="btns"><button disabled={busy || !questionDraft.trim()} onClick={() => void generate(questionDraft, parseLimitText(questionDraft), true)}>生成回答</button><button className="ghost" disabled={busy} onClick={() => setAdding(false)}>取消</button></div></div> : <button className="ghost" disabled={busy} onClick={() => setAdding(true)}>＋ 手动添加开放题</button>}
        {!!job.openAnswers?.length && <details className="saved-answers"><summary>已生成的回答 · {job.openAnswers.length} 道</summary>{job.openAnswers.map(a => answerCard(a, multi))}</details>}
      </div>}
    </>}
  </section>;
}
