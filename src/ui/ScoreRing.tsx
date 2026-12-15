/** 匹配度圆环。照原型 app.html 的 ringx */
export function ScoreRing({ score, size = 38 }: { score: number; size?: number }) {
  const r = size / 2 - 3; const around = 2 * Math.PI * r;
  return <svg className="ring" viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={`匹配度 ${score}`}>
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--s0)" strokeWidth="3" />
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${around * score / 100} ${around}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" fill="var(--ink)" fontSize="12" fontWeight="600">{score}</text>
  </svg>;
}
