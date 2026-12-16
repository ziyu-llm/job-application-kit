import { useCallback, useEffect, useRef, useState } from 'react';
import { filterJobs, groupOf, isHttpUrl, jobTodo, applyUrlOf, END_REASONS, END_REASON_LABELS, isLate, JOB_GROUPS, JOB_GROUP_LABELS, JOB_SORTS, JOB_SORT_LABELS, jobScore, jobStatusText, progressOf, recordProgress, setGroup, withFormDone, withoutProgress, withTodoAdded, type EndReason, type Job, type JobGroup, type JobSort, type Lang, type ManagerRoute } from '../../contracts';
import { removeJob, restoreJob, updateJobs } from '../../storage';
import { Dialog } from '../../ui/Dialog';
import { DotsIcon, Icon } from '../../ui/Icon';
import { Menu } from '../../ui/Menu';
import { companyName, JobDetail, roleName } from './JobDetail';
import type { JobMatch } from './useJobMatch';
import { useTodos } from './useTodos';
import './jobs.css';

interface Props {
  jobs?: Job[];
  loadError: string;
  /** 旧网址 #jobs/<组>：滚到那一列 */
  group?: JobGroup;
  selectedId?: string;
  match: JobMatch;
  /** 本机今天 YYYY-MM-DD */
  today: string;
  navigate: (route: ManagerRoute) => void;
  notify: (text: string, undo?: () => void) => void;
  /** 撤销删除以后：删掉期间生成好的内容补回去 */
  onRestored: (jobId: string) => Promise<void>;
}

export function JobsPage({ jobs, loadError, group, selectedId, match, today, navigate, notify, onRestored }: Props) {
  const todos = useTodos(today, notify);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<JobSort>('recent');
  const [menu, setMenu] = useState<{ job: Job; anchor: HTMLElement } | null>(null);
  const [editing, setEditing] = useState<Job | null>(null);
  const [ending, setEnding] = useState<Job | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<JobGroup | null>(null);
  const columns = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  /** 菜单里移走、删掉一张卡片后，原来的按钮没了，焦点要落到哪张卡片 */
  const refocus = useRef<{ ready: (jobs: Job[]) => boolean; id?: string } | null>(null);
  const all = jobs ?? [];
  const shown = filterJobs(all, { query, sort });
  const searching = !!query.trim();
  // 没点过卡片时先看第一个，和原型一样
  const selected = selectedId ? all.find(job => job.id === selectedId) : JOB_GROUPS.flatMap(item => filterJobs(all, { group: item }))[0];
  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (group && jobs) columns.current?.querySelector<HTMLElement>(`[data-drop=${group}]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [group, !!jobs]);

  useEffect(() => {
    if (!jobs || !refocus.current?.ready(jobs)) return;
    const { id } = refocus.current; refocus.current = null;
    const card = [...columns.current?.querySelectorAll<HTMLElement>('.job') ?? []].find(el => el.dataset.id === id);
    card?.querySelector<HTMLElement>('.dots')?.focus();
  }, [jobs]);

  async function attempt(work: () => Promise<void>, failed: string) {
    try { await work(); } catch { refocus.current = null; notify(failed); }
  }
  /** 撤销没成功时再给一次「撤销」，不让内容就这么丢了 */
  function undoable(text: string, undo: () => Promise<void>) {
    const tryUndo = () => void undo().catch(() => notify('撤销失败，请重试。', tryUndo));
    notify(text, tryUndo);
  }
  function move(job: Job, target: JobGroup, change: (latest: Job) => Job) {
    return attempt(async () => {
      let before: Job | undefined; let after: Job | undefined;
      await updateJobs([job.id], latest => { before = latest; after = recordProgress(latest, change(latest)); return after; });
      if (!before || !after) { notify('这个岗位已不存在。'); return; }
      const [old, moved] = [before, after];
      undoable(`${companyName(job)} 已移至「${JOB_GROUP_LABELS[target]}」`, async () => {
        let newer = false;
        await updateJobs([job.id], latest => {
          // 这中间投递进度又在别处变过，以新的为准
          if (latest.groupChangedAt !== moved.groupChangedAt) { newer = true; return latest; }
          // 只还原这一次动过的几项，别的内容不动
          const { group: _g, endReason: _r, groupChangedAt: _c, ...rest } = latest;
          const next: Job = { ...rest };
          if (old.group) next.group = old.group;
          if (old.endReason) next.endReason = old.endReason;
          if (old.groupChangedAt) next.groupChangedAt = old.groupChangedAt;
          if (progressOf(old).formDoneAt !== progressOf(moved).formDoneAt) {
            const { formDoneAt: _f, ...progress } = progressOf(latest);
            next.progress = progressOf(old).formDoneAt ? { ...progress, formDoneAt: progressOf(old).formDoneAt } : progress;
          }
          return withoutProgress(next, old, moved);
        });
        if (newer) notify('投递进度已在别处更新，未撤销。');
      });
    }, '保存失败，请重试。');
  }
  function requestMove(job: Job, target: JobGroup) {
    if (target === 'ended') setEnding(job);
    else if (groupOf(job) !== target) void move(job, target, latest => setGroup(latest, target));
  }
  function remove(job: Job) {
    return attempt(async () => {
      const removed = await removeJob(job.id);
      if (!removed) return;
      if (selectedId === job.id) navigate({ page: 'jobs' });
      undoable(`已删除「${companyName(job)}」`, async () => { await restoreJob(removed); await onRestored(job.id); });
    }, '删除失败，请重试。');
  }
  const planned = (job: Job) => !!todos.state?.manual.some(item => item.id === jobTodo(job).id);
  async function plan(job: Job) {
    const item = jobTodo(job);
    if (planned(job)) await todos.remove(item.id, companyName(job));
    else if (await todos.save(state => withTodoAdded(state, item))) notify(`「${companyName(job)}」已添加到今日待办`);
  }
  function open(job: Job) {
    navigate({ page: 'job', jobId: job.id });
    // 窄窗口里详情在卡片下面，点了要看得见
    requestAnimationFrame(() => detail.current?.scrollIntoView?.({ block: 'nearest' }));
  }
  const fromMenu = (work: () => void) => () => { menu?.anchor.focus(); setMenu(null); work(); };

  const search = <label className="srch"><Icon name="search" /><input type="search" aria-label="搜索岗位" placeholder="搜索公司或岗位" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} /></label>;
  return <section aria-label="我的投递">
    <header className="top"><h1>我的投递</h1></header>
    {loadError && <p role="alert" className="fail">{loadError}</p>}
    {!jobs && !loadError && <p role="status" className="sub">正在读取投递记录…</p>}
    {jobs && !all.length && <div className="tile"><h3>收进第一个岗位</h3><p className="sub">在招聘网页选中岗位描述后收进来，或从「新岗位」里挑选。</p>
      <div className="acts"><button type="button" className="btn pri big2" onClick={() => navigate({ page: 'radar' })}>查看新岗位</button></div></div>}
    {all.length > 0 && <>
      <div className="bar">{search}
        <select aria-label="岗位排序" className={sort === 'recent' ? '' : 'act'} value={sort} onChange={event => setSort(event.target.value as JobSort)}>{JOB_SORTS.map(item => <option key={item} value={item}>{JOB_SORT_LABELS[item]}</option>)}</select>
        <span className="end" role="status">{searching && <>显示 {shown.length} 个，共 {all.length} 个 <button type="button" className="lnk" onClick={() => setQuery('')}>清除搜索</button></>}</span>
      </div>
      <div className="jw"><div className="cols4" ref={columns}>{JOB_GROUPS.map(item => {
        const rows = shown.filter(job => groupOf(job) === item);
        return <section key={item} className={`col${over === item ? ' over' : ''}`} data-drop={item} aria-label={JOB_GROUP_LABELS[item]}
          onDragOver={event => { if (dragging) { event.preventDefault(); if (over !== item) setOver(item); } }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null); }}
          onDrop={event => {
            const job = all.find(one => one.id === dragging);
            setOver(null); setDragging(null);
            if (job) { event.preventDefault(); if (groupOf(job) !== item) requestMove(job, item); }
          }}>
          <header><i className="dot" data-g={item} /><h2>{JOB_GROUP_LABELS[item]}</h2><span className="n">{rows.length}</span></header>
          {rows.map(job => <div key={job.id} data-id={job.id} className={`job${selected?.id === job.id ? ' sel' : ''}${dragging === job.id ? ' drag' : ''}`} draggable
            onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', companyName(job)); setTimeout(() => setDragging(job.id)); }}
            onDragEnd={() => { setDragging(null); setOver(null); }}>
            <button type="button" className="job-open" aria-current={selected?.id === job.id || undefined} title={`${companyName(job)}\n${roleName(job)}`} onClick={() => open(job)}>
              <b>{companyName(job)}</b><span>{roleName(job)}</span>
              <em><span className={isLate(job) ? 'late' : ''}>{jobStatusText(job)}</span><i className="n" aria-label={jobScore(job) === null ? '匹配度未生成' : `匹配度 ${jobScore(job)}`}>{jobScore(job) ?? '—'}</i></em>
            </button>
            <button type="button" className="dots" aria-label={`${companyName(job)} 的更多操作`} title="更多操作" aria-haspopup="menu" aria-expanded={menu?.job.id === job.id}
              onClick={event => { const anchor = event.currentTarget; setMenu(menu?.job.id === job.id ? null : { job, anchor }); }}><DotsIcon /></button>
          </div>)}
          {!rows.length && <div className="empty">{searching ? '无符合条件的岗位' : '拖放到此处'}</div>}
        </section>;
      })}</div>
        {selected ? <JobDetail key={selected.id} ref={detail} job={selected} jobs={all} match={match} navigate={navigate}
          onEdit={() => setEditing(selected)} onEnd={() => setEnding(selected)}
          onSubmitted={() => { open(selected); return move(selected, 'submitted', latest => withFormDone(latest)); }} onSearch={setQuery} />
          : <aside className="det" aria-label="岗位详情" role="status"><p className="sub">这个岗位已不存在。</p></aside>}
      </div>
    </>}
    {menu && <Menu anchor={menu.anchor} label={`${companyName(menu.job)} 的更多操作`} onClose={closeMenu}>
      <button type="button" role="menuitem" onClick={fromMenu(() => setEditing(menu.job))}>编辑岗位信息</button>
      <button type="button" role="menuitem" onClick={fromMenu(() => void plan(menu.job))}>{planned(menu.job) ? '移出今日待办' : '添加到今日待办'}</button><hr /><small>移至</small>
      {JOB_GROUPS.filter(item => item !== groupOf(menu.job)).map(item => <button type="button" role="menuitem" key={item} onClick={fromMenu(() => {
        if (item !== 'ended') refocus.current = { id: menu.job.id, ready: now => now.some(one => one.id === menu.job.id && groupOf(one) === item) };
        requestMove(menu.job, item);
      })}><i className="dot" data-g={item} />{JOB_GROUP_LABELS[item]}</button>)}
      <hr /><button type="button" role="menuitem" className="del" onClick={fromMenu(() => {
        const column = shown.filter(one => groupOf(one) === groupOf(menu.job)); const at = column.findIndex(one => one.id === menu.job.id);
        refocus.current = { id: (column[at + 1] ?? column[at - 1])?.id, ready: now => !now.some(one => one.id === menu.job.id) };
        void remove(menu.job);
      })}>删除岗位</button>
    </Menu>}
    {ending && <Dialog title="选择结束原因" onClose={() => setEnding(null)}><p className="sub" style={{ marginBottom: 14 }}>{companyName(ending)}，{roleName(ending)}</p>
      <div className="reasons">{END_REASONS.map(reason => <button key={reason} type="button" className="btn big2" onClick={() => { setEnding(null); refocus.current = { id: ending.id, ready: now => now.some(one => one.id === ending.id && groupOf(one) === 'ended') }; void move(ending, 'ended', latest => setGroup(latest, 'ended', reason)); }}>{END_REASON_LABELS[reason]}</button>)}</div>
      <div className="acts"><button type="button" className="lnk" onClick={() => setEnding(null)}>取消</button></div></Dialog>}
    {editing && <EditDialog job={editing} onClose={() => setEditing(null)} onSave={async change => {
      let found = false;
      await updateJobs([editing.id], latest => { found = true; return change(latest); });
      setEditing(null); notify(found ? '岗位信息已保存' : '这个岗位已不存在。');
    }} />}
  </section>;
}

function EditDialog({ job, onClose, onSave }: { job: Job; onClose: () => void; onSave: (change: (latest: Job) => Job) => Promise<void> }) {
  const link = applyUrlOf(job) ?? '';
  const [company, setCompany] = useState(job.company);
  const [role, setRole] = useState(job.role);
  const [lang, setLang] = useState<Lang>(job.lang);
  const [url, setUrl] = useState(link);
  const [error, setError] = useState('');
  return <Dialog title="编辑岗位信息" onClose={onClose}><form noValidate onSubmit={event => {
    event.preventDefault();
    // 原来就空着的不强求：公司名还没认出来时，也能先补投递链接
    if ((job.company.trim() && !company.trim()) || (job.role.trim() && !role.trim())) { setError('请填写公司和岗位。'); return; }
    if (url.trim() && !isHttpUrl(url)) { setError('投递链接需以 http:// 或 https:// 开头。'); return; }
    // 只改这次动过的几项，别处刚改的不盖掉
    setError(''); void onSave(latest => {
      const next = { ...latest };
      if (company !== job.company) next.company = company.trim();
      if (role !== job.role) next.role = role.trim();
      if (lang !== job.lang) { next.lang = lang; next.jd = { ...latest.jd, lang }; }
      if (url !== link) { if (url.trim()) next.applyUrl = url.trim(); else delete next.applyUrl; }
      return next;
    }).catch(() => setError('保存失败，请重试。'));
  }}>
    <label className="fd"><span>公司</span><input value={company} onChange={event => setCompany(event.target.value)} /></label>
    <label className="fd"><span>岗位</span><input value={role} onChange={event => setRole(event.target.value)} /></label>
    <label className="fd"><span>投递语言</span><select value={lang} onChange={event => setLang(event.target.value as Lang)}><option value="zh">中文</option><option value="en">英文</option></select></label>
    <label className="fd"><span>投递链接</span><input type="url" placeholder="https://" value={url} onChange={event => setUrl(event.target.value)} /></label>
    {error && <p role="alert" className="fail">{error}</p>}
    <div className="acts"><button type="button" className="btn big2" onClick={onClose}>取消</button><button className="btn pri big2">保存</button></div>
  </form></Dialog>;
}
