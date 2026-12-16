// 点中网页上的一个空框：列出能填的内容，选一条填入。样子和开放题那一页一样（ui.md）
import { useEffect, useState } from 'react';
import { countByUnit, fillMissingMessage, limitFromField, limitOverBy, matchCandidateOption, questionTitle, suggestFill, withTailoredText, type FillCandidate, type Job, type Lang, type Profile } from '../../contracts';
import type { PanelConnection } from '../sidepanel/connection';
import { allFillCandidates, candidateDetail, candidateKey } from './candidates';
import { unitName, unitOf } from './AnswerPage';
import { Back, COPY, copyText, Line } from './parts';
import type { FocusedBox } from './useFocused';

interface Props { connection: PanelConnection; tabId: number; target: FocusedBox; profile: Profile; lang: Lang; job?: Job; onBack: () => void; /** 没认出是开放题的多行框、认不出的单行框，也能当开放题 */ onAsk?: (question: string) => void }
export function FieldPage({ connection, tabId, target, profile, lang, job, onBack, onAsk }: Props) {
  const { field, frameId } = target;
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [failed, setFailed] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  useEffect(() => { setNotice(null); setFailed([]); setSearch(null); }, [target]);
  const title = questionTitle(field.label) || field.placeholder || field.name || '未命名输入框';
  const question = field.question ?? questionTitle(field.label); const multi = field.tag === 'textarea' || field.tag === 'contenteditable'; const limit = limitFromField(field);
  const ctx = { profile, lang, job };
  const suggestions = suggestFill(field, ctx).filter(one => one.value.trim());
  const option = field.tag === 'select' && suggestions[0] ? matchCandidateOption(field.options ?? [], suggestions[0]) : null;
  const words = search?.trim().toLowerCase() ?? '';
  const found = search === null ? [] : withTailoredText(allFillCandidates(profile, lang, job), profile, job).filter(one => one.value.trim() && `${one.label} ${one.value} ${one.original ?? ''}`.toLowerCase().includes(words));

  async function fill(one: FillCandidate) {
    if (busy || one.blocked) return;
    const value = field.tag === 'select' ? matchCandidateOption(field.options ?? [], one) : one.value;
    const fails = (text: string) => { setFailed(old => [...old, candidateKey(one)]); setNotice({ text, bad: true }); };
    if (value === null) return fails('下拉框中没有匹配的选项，请手动选择。');
    setBusy(true); setNotice(null);
    try {
      const result = await connection.fill(tabId, frameId, field.fieldToken, value);
      if (result.ok) setNotice({ text: '已填入网页' }); else fails(`${result.error ?? '填入失败'}。可复制后手动粘贴。`.replace('。。', '。'));
    } finally { setBusy(false); }
  }
  const copy = async (one: FillCandidate) => setNotice(await copyText(one.value) ? { text: '已复制' } : { text: '复制失败，请手动复制。', bad: true });
  function row(one: FillCandidate) {
    const own = one.from === 'thought' || one.from === 'answer'; const unit = unitOf(limit, one.otherLang ?? lang); const name = unitName(unit);
    const over = own ? limitOverBy(one.value, limit) : 0;
    const notes = [one.label, one.otherLang && (one.otherLang === 'zh' ? '中文' : '英文'), one.tailored && '改过的句子', own ? `${countByUnit(one.value, unit)} ${name}` : candidateDetail(one, profile, lang), one.derived && '由英文姓名拆分，请核对'].filter(Boolean).join('，');
    return <div className="pgr wrap cand" key={candidateKey(one)}><div><b title={one.value}>{one.value}</b><small>{notes}</small>{over > 0 && <small className="wn">超出 {over} {name}</small>}{one.blocked && <small className="wn">有【填：…】未补充，请先修改</small>}</div>
      <button type="button" className="ib" aria-label={`复制：${one.label}`} title="复制" disabled={one.blocked} onClick={() => void copy(one)}><Line>{COPY}</Line></button>
      {!failed.includes(candidateKey(one)) && <button type="button" className="r" aria-label={`填入：${one.label}`} disabled={busy || one.blocked} onClick={() => void fill(one)}>填入</button>}</div>;
  }
  return <><Back onClick={onBack} /><div className="pq">{title}</div>
    <div aria-live="polite">{notice ? <p className={notice.bad ? 'warn note' : 'sub note'} role="status">{notice.text}</p> : option && <p className="sub note">匹配到选项「{option}」</p>}</div>
    <div className="pgl">{suggestions.map(row)}</div>
    {!suggestions.length && <p className="sub note">{fillMissingMessage(field, ctx) ?? '未识别此输入框，可在全部资料中查找。'}</p>}
    {(multi || (field.tag === 'input' && (field.inputType === 'text' || !field.inputType) && !suggestions.length)) && onAsk && question && <button type="button" className="btn cta" onClick={() => onAsk(question)}>作为开放题生成回答</button>}
    {search === null ? <button type="button" className="lnk find" onClick={() => setSearch('')}>在全部资料中查找</button>
      : <div className="find"><input type="search" autoFocus aria-label="在全部资料中查找" placeholder="例如：邮箱、GPA" value={search} onChange={event => setSearch(event.target.value)} /><div className="pgl">{found.map(row)}{!found.length && <p className="sub">没有匹配的资料，请换个关键词。</p>}</div></div>}
  </>;
}
