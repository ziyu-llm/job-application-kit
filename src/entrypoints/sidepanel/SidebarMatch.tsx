import { isMatchV2, overallScore, matchVerdict, MATCH_VERDICT_LABELS, MATCH_DIMENSION_LABELS, langConflict, type CompanyPack, type Lang } from '../../contracts';
const BANDS = ['不合适', '偏弱', '一般', '合适', '很合适'];
export function SidebarMatch({ pack, onSwitchLanguage, disabled }: { pack: CompanyPack; onSwitchLanguage: (lang: Lang) => void; disabled: boolean }) {
  if (!pack.match) return <p>岗位原文已保存，还没有匹配度。</p>;
  if (!isMatchV2(pack.match)) return <p>这是旧版匹配结果，点「生成匹配度」更新。</p>;
  const match = pack.match; const score = overallScore(match); const band = Math.min(4, Math.floor(score / 20)); const conflict = langConflict(pack.lang, match);
  return <div className="paper sidebar-match" aria-label="匹配度">
    <div className="score-top"><strong>{score}</strong><span>/ 100</span><b>{MATCH_VERDICT_LABELS[matchVerdict(score)][match.lang]}</b></div>
    <div className="scale" aria-label={`匹配度 ${score} 分`}><div className="scale-track">{BANDS.map((label, i) => <i key={label} className={i === band ? 'on' : ''} />)}<span style={{ left: `${score}%` }} /></div><div className="scale-labels">{BANDS.map((label, i) => <span key={label} className={i === band ? 'on' : ''}>{label}</span>)}</div></div>
    {conflict && <div className="note warn match-language-reminder" role="note"><p>岗位描述提到需要{conflict.lang === 'en' ? '英文' : '中文'}简历：「{conflict.quote}」</p><button className="link" disabled={disabled} onClick={() => onSwitchLanguage(conflict.lang)}>改用{conflict.lang === 'en' ? '英文' : '中文'}简历</button></div>}
    <p className="advice">{match.advice}</p>
    <div className="bars">{match.dimensions.map(d => <div className={`bar${d.score < 50 ? ' low' : ''}`} key={d.dimension}><span>{MATCH_DIMENSION_LABELS[d.dimension][match.lang]}</span><div className="track" role="meter" aria-label={MATCH_DIMENSION_LABELS[d.dimension][match.lang]} aria-valuemin={0} aria-valuemax={100} aria-valuenow={d.score}><i style={{ width: `${d.score}%` }} /></div><b>{d.score}</b></div>)}</div>
    <details className="more"><summary>总评、能用上的、差距</summary><p>{match.overview}</p>{match.strengths.length > 0 && <><h3>能用上的</h3><ul>{match.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></>}{match.gaps.length > 0 && <><h3>差距</h3><ul>{match.gaps.map((s, i) => <li key={i}>{s}</li>)}</ul></>}</details>
  </div>;
}
