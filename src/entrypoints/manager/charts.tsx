// 看板上的图，画法照原型 app.html 的 donut、strip、bars、funnel、heat。鼠标停上去的说明写在 data-tip，由 BoardPage 显示。
import { dayText, JOB_GROUPS, JOB_GROUP_LABELS, jobStatusText, LATE_DAYS, mondayOf, monthOf, type JobGroup, type Waiting, type Week } from '../../contracts';

const COLOR: Record<JobGroup, string> = { todo: 'var(--c0)', submitted: 'var(--c1)', interviewing: 'var(--c2)', ended: 'var(--c3)' };

/** 环形：现在四组各有多少 */
export function Donut({ counts, size = 124 }: { counts: Record<JobGroup, number>; size?: number }) {
  const total = JOB_GROUPS.reduce((sum, group) => sum + counts[group], 0);
  const r = size / 2 - 10; const round = 2 * Math.PI * r; const c = size / 2;
  let before = 0;
  return <svg className="ch" viewBox={`0 0 ${size} ${size}`} style={{ maxWidth: size }} role="img" aria-label={`共 ${total} 个岗位：${JOB_GROUPS.map(group => `${JOB_GROUP_LABELS[group]} ${counts[group]} 个`).join('，')}`}>
    {JOB_GROUPS.map(group => {
      const length = counts[group] / total * round; const offset = before; before += length;
      // 两段之间留 3 的空；只有一组时画满
      return counts[group] > 0 && <circle key={group} cx={c} cy={c} r={r} fill="none" stroke={COLOR[group]} strokeWidth="15" strokeDasharray={`${counts[group] === total ? round : Math.max(1, length - 3)} ${round}`} strokeDashoffset={-offset} transform={`rotate(-90 ${c} ${c})`} data-tip={`${JOB_GROUP_LABELS[group]}：${counts[group]} 个`} />;
    })}
    <text className="v" x={c} y={c + 6} textAnchor="middle" style={{ fontSize: size * .25 }}>{total}</text><text x={c} y={c + 26} textAnchor="middle">个岗位</text>
  </svg>;
}

/** 点：投出去的每一个等了多少天。虚线是满三周 */
export function WaitStrip({ rows, w = 400, h = 112 }: { rows: Waiting['rows']; w?: number; h?: number }) {
  const base = h - 24; const longest = rows.at(-1)?.days ?? 0;
  // 一般画到 30 天，照原型；有等得更久的，刻度改成三周的倍数
  const unit = LATE_DAYS * Math.ceil(longest / (LATE_DAYS * 5)); const span = longest <= 30 ? 30 : Math.ceil(longest / unit) * unit + 2;
  const ticks = longest <= 30 ? [0, 7, 14, 21, 28] : Array.from({ length: Math.floor(span / unit) + 1 }, (_, i) => i * unit);
  const x = (days: number) => 14 + days / span * (w - 28);
  const dots: { x: number; level: number }[] = [];
  for (const row of rows) {
    const at = x(row.days); let level = 0;
    while (dots.some(dot => dot.level === level && Math.abs(dot.x - at) < 17)) level++;
    dots.push({ x: at, level });
  }
  // 同一天投了很多个，叠得太高就挤紧一点
  const step = Math.min(17, (base - 22) / Math.max(1, ...dots.map(dot => dot.level)));
  return <svg className="ch" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={rows.length ? `等待天数从 ${rows[0]!.days} 天到 ${longest} 天` : '等待时长'}>
    <line className="ax" x1="0" x2={w} y1={base + .5} y2={base + .5} />
    {ticks.map(days => <text key={days} x={x(days)} y={h - 6} textAnchor="middle">{days ? `${days / 7} 周` : '当天'}</text>)}
    <line className="ax" x1={x(LATE_DAYS)} x2={x(LATE_DAYS)} y1="4" y2={base} strokeDasharray="3 4" />
    {rows.map(({ job, days }, i) => <circle key={job.id} cx={dots[i]!.x} cy={base - 12 - dots[i]!.level * step} r="6.5" fill={days >= LATE_DAYS ? 'var(--c0)' : 'var(--c1)'} stroke="var(--card)" strokeWidth="2" data-tip={`${job.company || '公司名待填写'}：${jobStatusText(job)}`} />)}
  </svg>;
}

/** 每周：新增和投递，两根并排 */
export function WeekBars({ weeks, w = 720, h = 128 }: { weeks: Week[]; w?: number; h?: number }) {
  const base = h - 22; const band = w / weeks.length; const bw = Math.min(14, band * .3); const r = 4;
  const most = Math.max(4, ...weeks.flatMap(week => [week.got, week.sent])); const scale = base - 20;
  return <svg className="ch" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={weeks.map((week, i) => `${i === weeks.length - 1 ? '本周' : dayText(week.monday)}新增 ${week.got} 个、投递 ${week.sent} 个`).join('；')}>
    <line className="ax" x1="0" x2={w} y1={base + .5} y2={base + .5} />
    {weeks.map((week, i) => {
      const middle = i * band + band / 2; const last = i === weeks.length - 1; const label = last ? '本周' : dayText(week.monday);
      return <g key={week.monday}>
        {([['got', 'var(--cg)', '新增'], ['sent', 'var(--c1)', '投递']] as const).map(([key, fill, name], side) => {
          const value = week[key]; if (!value) return null;
          const height = Math.max(r, value / most * scale); const left = middle + (side ? 1.5 : -bw - 1.5);
          return <g key={key}>
            <path d={`M${left},${base} v${-height + r} a${r},${r} 0 0 1 ${r},${-r} h${bw - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${height - r} z`} fill={fill} data-tip={`${last ? label : `${label} 那一周`}，${name} ${value} 个`} />
            <text className={side ? 'v' : 'v2'} x={left + bw / 2} y={base - height - 6} textAnchor="middle">{value}</text>
          </g>;
        })}
        <text className={last ? 'v' : ''} x={middle} y={h - 4} textAnchor="middle">{label}</text>
      </g>;
    })}
  </svg>;
}

/** 漏斗：收进来 → 投出去 → 进了面试 */
export function Funnel({ counts, w = 400, h = 180 }: { counts: { total: number; submitted: number; interviewing: number }; w?: number; h?: number }) {
  const values = [counts.total, counts.submitted, counts.interviewing]; const labels = ['新增岗位', '已投递', '进入面试'];
  const bw = Math.min(110, w * .18); const top = 58; const full = h - top - 4;
  const x = (i: number) => i * (w - bw) / 2;
  const height = (value: number) => value ? Math.max(8, value / values[0]! * full) : 2;
  const y = (value: number) => top + (full - height(value)) / 2;
  /** 占前一步的百分之几；前一步是 0 就不写 */
  const rate = (i: number) => values[i - 1] ? `转化率 ${Math.round(values[i]! / values[i - 1]! * 100)}%` : '';
  return <svg className="ch" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={values.map((value, i) => `${labels[i]} ${value} 个${i && rate(i) ? `，${rate(i)}` : ''}`).join('；')}>
    {[0, 1].map(i => {
      const [x1, x2] = [x(i) + bw, x(i + 1)]; const m = (x1 + x2) / 2; const [a, b] = [values[i]!, values[i + 1]!];
      return <path key={i} d={`M${x1},${y(a)} C${m},${y(a)} ${m},${y(b)} ${x2},${y(b)} V${y(b) + height(b)} C${m},${y(b) + height(b)} ${m},${y(a) + height(a)} ${x1},${y(a) + height(a)} Z`} fill="var(--s0)" />;
    })}
    {values.map((value, i) => {
      const anchor = i === 2 ? 'end' : 'start'; const at = i === 2 ? w : x(i);
      return <g key={i}>
        <rect x={x(i)} y={y(value)} width={bw} height={height(value)} rx={value ? 4 : 1} fill={value ? 'var(--accent)' : 'var(--line)'} data-tip={`${labels[i]}：${value} 个`} />
        <text x={at} y="24" textAnchor={anchor}><tspan className="big">{value}</tspan><tspan className="lab" dx="6">{labels[i]}</tspan></text>
        {i > 0 && <text x={at} y="43" textAnchor={anchor}>{rate(i)}</text>}
      </g>;
    })}
  </svg>;
}

/** 格子：哪几天在忙求职。一列是一周，从周一到周日 */
export function Heat({ days, today, weeks = 16, cell = 17, gap = 4 }: { days: Map<number, number>; today: number; weeks?: number; cell?: number; gap?: number }) {
  const step = cell + gap; const w = weeks * step - gap; const first = mondayOf(today) - (weeks - 1) * 7;
  const cells = Array.from({ length: today - first + 1 }, (_, i) => ({ day: first + i, count: days.get(first + i) ?? 0 }));
  const months = Array.from({ length: weeks }, (_, i) => ({ i, month: monthOf(first + i * 7) }))
    // 一个月只写一次；最右边和不到两周就换月的写不下
    .filter(({ i, month }) => (i === 0 || monthOf(first + (i - 1) * 7) !== month) && i < weeks - 1 && (i > 0 || monthOf(first + 14) === month));
  return <>
    <svg className="ch" viewBox={`0 0 ${w} ${18 + 7 * step - gap}`} style={{ maxWidth: w }} role="img" aria-label={`近 ${weeks} 周有 ${cells.filter(one => one.count).length} 天有操作，共 ${cells.reduce((sum, one) => sum + one.count, 0)} 项`}>
      {months.map(({ i, month }) => <text key={i} x={i * step} y="10">{month}月</text>)}
      {cells.map(({ day, count }, i) => <rect key={day} x={Math.floor(i / 7) * step} y={18 + i % 7 * step} width={cell} height={cell} rx="4" fill={`var(--s${Math.min(3, count)})`} data-tip={`${dayText(day)}：${count ? `${count} 项操作` : '无操作'}`} />)}
    </svg>
    <div className="lg scale">少 {[0, 1, 2, 3].map(level => <i key={level} className="dot" style={{ background: `var(--s${level})` }} />)} 多</div>
  </>;
}
