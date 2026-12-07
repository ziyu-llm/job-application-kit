import { useState } from 'react';
import {
  applyStepsDone, currentPackStep, filterPacks, groupCounts, groupOf, groupText, nextUp, packScore, packStatusText, progressOf, sameCompanyCount,
  PACK_GROUPS, PACK_GROUP_LABELS, PACK_NEXT_ACTION, PACK_SORTS, PACK_SORT_LABELS, END_REASONS, END_REASON_LABELS,
  type CompanyPack, type EndReason, type PackGroup, type PackSort,
} from '../../contracts';

const groupHint: Record<PackGroup, string> = {
  todo: '收进来了，还没投出去', submitted: '已投出去，在等消息', interviewing: '正在准备面试', ended: '已经结束的投递',
};
const companyName = (pack: CompanyPack) => pack.company || '公司名待填写';
const roleName = (pack: CompanyPack) => pack.role || '岗位名待填写';

function Pips({ pack }: { pack: CompanyPack }) {
  const progress = progressOf(pack);
  return <span className="pips" aria-label={`已完成 ${applyStepsDone(pack)} 步`}>{[progress.resume !== 'todo', !!progress.applyOpenedAt, !!progress.formDoneAt].map((done, index) => <i key={index} className={done ? 'on' : ''} />)}</span>;
}

export function JobsHome({ packs, disabled, onGroup, onOpen }: {
  packs: CompanyPack[]; disabled: boolean; onGroup: (group: PackGroup) => void; onOpen: (pack: CompanyPack) => void;
}) {
  const next = nextUp(packs);
  const counts = groupCounts(packs);
  return <>
    {next.length > 0 && <section aria-labelledby="next-up-title">
      <h2 className="list-h" id="next-up-title">接着做</h2>
      <ul className="paper next-up">{next.map(pack => {
        const group = groupOf(pack);
        const step = group === 'interviewing' ? 'interview' : currentPackStep(pack);
        return <li key={pack.id}>
          <div><strong>{companyName(pack)}</strong><p>{roleName(pack)}</p><p className="cap">{packStatusText(pack)} {group === 'todo' && <Pips pack={pack} />}</p></div>
          <button className="sm" disabled={disabled} onClick={() => onOpen(pack)}>{PACK_NEXT_ACTION[step]}</button>
        </li>;
      })}</ul>
    </section>}
    <section aria-labelledby="my-jobs-title">
      <h2 className="list-h" id="my-jobs-title">我的投递 <span>{packs.length}</span></h2>
      <div className="paper group-tiles">{PACK_GROUPS.map(group => <button key={group} data-group={group} disabled={disabled} onClick={() => onGroup(group)}>
        <b>{counts[group]}</b><span><i className="group-dot" />{PACK_GROUP_LABELS[group]}</span>
      </button>)}</div>
    </section>
  </>;
}

export function JobsGroup({ packs, group, query, sort, disabled, onQuery, onSort, onBack, onOpen }: {
  packs: CompanyPack[]; group: PackGroup; query: string; sort: PackSort; disabled: boolean;
  onQuery: (query: string) => void; onSort: (sort: PackSort) => void; onBack: () => void;
  onOpen: (pack: CompanyPack) => void;
}) {
  const label = PACK_GROUP_LABELS[group];
  const list = filterPacks(packs, { group, query, sort });
  const counts = groupCounts(packs);
  return <>
    <header className="group-heading" data-group={group}><button className="link group-back" onClick={onBack}>‹ 返回</button>
      <h1><i className="group-dot" />{label} <span>{counts[group]}</span></h1><p>{groupHint[group]}</p>
    </header>
    <div className="group-tools">
      <label className="job-search">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
        <input type="search" aria-label="搜索岗位" placeholder={`在「${label}」里搜`} value={query} onChange={event => onQuery(event.target.value)} />
      </label>
      <select aria-label="岗位排序" value={sort} onChange={event => onSort(event.target.value as PackSort)}>{PACK_SORTS.map(option => <option key={option} value={option}>{PACK_SORT_LABELS[option]}</option>)}</select>
    </div>
    <ul className="paper job-list" aria-label={`${label}的岗位`}>
      {list.map(pack => {
        const same = pack.company.trim() ? sameCompanyCount(packs, pack) : 0;
        return <li className="job-row" key={pack.id}>
          <span className="pack-score">{packScore(pack) ?? '—'}</span>
          <div className="pack-main">
            <button className="home-pack" aria-label={`${companyName(pack)}，${roleName(pack)}`} disabled={disabled} onClick={() => onOpen(pack)}><span>{companyName(pack)}</span></button>
            <div className="pack-role-line">
              <span className="pack-role" title={roleName(pack)}>{roleName(pack)}</span>
              {same > 1 && <button className="link same-company" disabled={disabled} onClick={() => onQuery(pack.company)}>这家共 {same} 个</button>}
            </div>
          </div>
          <span className="pack-stage">{packStatusText(pack)}</span>
        </li>;
      })}
      {!list.length && <li className="empty-group">{query.trim() ? `没有搜到「${query.trim()}」。` : `还没有${label}的岗位。`}</li>}
    </ul>
  </>;
}

export function GroupControl({ pack, disabled, onChange }: {
  pack: CompanyPack; disabled: boolean; onChange: (group: PackGroup, reason?: EndReason) => void;
}) {
  const [ending, setEnding] = useState(false);
  return <div className="group-control" data-group={groupOf(pack)}>
    <select aria-label="投递进度" value="" disabled={disabled} onChange={event => {
      const group = event.target.value as PackGroup;
      if (group === 'ended') setEnding(true);
      else { setEnding(false); onChange(group); }
    }}>
      <option value="" disabled>{groupText(pack)}</option>
      {PACK_GROUPS.map(group => <option key={group} value={group}>{PACK_GROUP_LABELS[group]}</option>)}
    </select>
    {ending && <div className="end-picker paper">
      <label>结束原因<select value="" disabled={disabled} onChange={event => {
        onChange('ended', event.target.value as EndReason); setEnding(false);
      }}><option value="" disabled>选一个原因</option>{END_REASONS.map(reason => <option key={reason} value={reason}>{END_REASON_LABELS[reason]}</option>)}</select></label>
      <button className="link" onClick={() => setEnding(false)}>取消</button>
    </div>}
  </div>;
}
