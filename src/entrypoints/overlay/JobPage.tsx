// 岗位页上的浮窗：一键收进来，后台生成匹配度。照原型 app.html 的 ?p=side&pg2=job
import { useState } from 'react';
import { groupOf, isMatchV2, JOB_GROUP_LABELS, jobScore, MATCH_VERDICT_LABELS, matchVerdict, textLang, type Job, type JobPageRead } from '../../contracts';
import { updateJobs } from '../../storage';
import { isJdOf } from '../../storage/jobs';
import { Dims } from '../../ui/Dims';
import { fixFor } from '../manager/problem';
import type { PanelConnection } from '../sidepanel/connection';
import type { OpenMain } from './Overlay';
import { ALERT, DOC, Heading, hostOf, IMPORT, Line, Ring, Status, words } from './parts';
import type { Page } from './usePage';
import { collectPage, ENOUGH, pickedOn, useMatch, type MatchState } from './usePageJob';

export interface PageSource { connection: PanelConnection; tabId: number; page: Page }
/** 点「收进」：连点只收一个。收好了就开始生成匹配度 */
export function useCollect({ connection, tabId, page }: PageSource, match: MatchState) {
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  async function collect(given?: string) {
    if (saving) return;
    setSaving(true); setError('');
    try { const job = await collectPage(connection, tabId, page, given); if (!isMatchV2(job.match)) match.run(job.id); }
    catch (problem) { setError(problem instanceof Error ? problem.message : '保存失败，请重试。'); }
    finally { setSaving(false); }
  }
  return { saving, error, collect };
}

const placeOf = (job: Job) => groupOf(job) === 'todo' ? '已加入「待投递」' : `位于「${JOB_GROUP_LABELS[groupOf(job)]}」`;
export const roleOn = (page: Page, job: Job) => job.role || page.title || '岗位名待填写';

export function JobPage({ read, job, openMain, ...source }: PageSource & { read: JobPageRead | null; job?: Job; openMain: OpenMain }) {
  const { page } = source;
  const match = useMatch(job);
  const { saving, error, collect } = useCollect(source, match);
  const [reading, setReading] = useState<string | null>(null);
  if (!job) {
    const chosen = read?.selection.length ?? 0; const ready = !!read?.jd || chosen >= ENOUGH;
    return <><Heading title={read?.role || page.title || hostOf(page.url)} note={read?.company || hostOf(page.url)} />
      {!read?.jd && <div aria-live="polite"><Status icon={<Line className="ic bi">{DOC}</Line>} title="选中岗位描述" note={ready ? `已选中 ${words(read!.selection)}` : '未能自动读取，请在网页上选中'} /></div>}
      {error && <p role="alert" className="fail">{error}</p>}
      <button type="button" className="btn pri cta" disabled={saving || !ready} onClick={() => void collect()}>收进我的投递</button></>;
  }
  if (reading === job.id) return <JdEditor job={job} locked={match.working} onClose={() => setReading(null)} />;
  const score = jobScore(job); const picked = pickedOn(read);
  const { fix, text } = match.problem ?? {};
  return <><Heading title={roleOn(page, job)} note={fix === 'resume' || fix === 'key' ? `${job.company || hostOf(page.url)}，${placeOf(job)}` : job.company || hostOf(page.url)} />
    <div aria-live="polite">{isMatchV2(job.match) && score !== null ? <div className="pmt"><Ring percent={score} kind="score" /><div><b aria-label={`匹配度 ${score}，${MATCH_VERDICT_LABELS[matchVerdict(score)].zh}`}>{MATCH_VERDICT_LABELS[matchVerdict(score)].zh}</b><small>{placeOf(job)}</small></div></div>
      : match.working ? <Status icon={<Ring percent={26} kind="spin" />} title="正在分析匹配度" note={`岗位${placeOf(job)}`} />
        : fix === 'resume' ? <Status icon={<Line className="ic bi">{IMPORT}</Line>} title="导入简历" note="用于生成匹配度" />
          : fix === 'key' ? <Status icon={<Line className="ic bi">{ALERT}</Line>} title="填写 API key" note="用于生成匹配度" />
            : text ? <div className="wide"><Status icon={<Line className="ic bi wn">{ALERT}</Line>} title="匹配度未生成" note={text}><button type="button" className="btn stop" onClick={() => match.run(job.id)}>重试</button></Status></div> : null}</div>
    {isMatchV2(job.match) && <><Dims dimensions={job.match.dimensions} /><div className="duo"><a className="btn" {...openMain({ page: 'job', jobId: job.id })}>查看详情</a><a className="btn pri" {...openMain({ page: 'tailor', jobId: job.id })}>改简历</a></div></>}
    {fix === 'resume' && <a className="btn pri cta" {...openMain({ page: 'resume' })}>去导入</a>}
    {fix === 'key' && <a className="btn pri cta" {...openMain({ page: 'key' })}>前往设置</a>}
    {text && !fix && fixFor(text) && <a className="btn cta" {...openMain(fixFor(text)!.to)}>{fixFor(text)!.label}</a>}
    {!isMatchV2(job.match) && !match.working && !match.problem && <button type="button" className="btn pri cta" onClick={() => match.run(job.id)}>生成匹配度</button>}
    <div className="pgl"><div className="pgr"><Line>{DOC}</Line><div><b>岗位描述</b><small>{words(job.jd.text)}</small></div><button type="button" className="r" aria-label="查看岗位描述" onClick={() => setReading(job.id)}>查看</button></div>
      {/* 一页有几个岗位，选中了还没收的那个 */}
      {picked && !isJdOf(job, picked) && <CollectRow read={read} {...source} />}</div>
  </>;
}

/** 看取到了什么，不对就改。改了以后原来的匹配度对不上，要重新生成 */
function JdEditor({ job, locked, onClose }: { job: Job; locked: boolean; onClose: () => void }) {
  const [text, setText] = useState(job.jd.text);
  const [error, setError] = useState('');
  const changed = text.trim() !== job.jd.text.trim();
  async function save() {
    setError('');
    const next = text.trim(); const lang = textLang(next);
    try { await updateJobs([job.id], ({ match: _old, ...latest }) => ({ ...latest, lang, jdRead: latest.jdRead ?? latest.jd.text, jd: { ...latest.jd, lang, text: next } })); onClose(); }
    catch { setError('保存失败，请重试。'); }
  }
  return <><Heading title="岗位描述" note={locked ? '匹配度生成完成后可修改' : changed && isMatchV2(job.match) ? '保存后需重新生成匹配度' : '读取有误时可直接修改'} />
    <textarea className="jdt" aria-label="岗位描述" value={text} readOnly={locked} onChange={event => setText(event.target.value)} />
    {error && <p role="alert" className="fail">{error}</p>}
    <div className="duo"><button type="button" className="btn" onClick={onClose}>{changed ? '取消' : '返回'}</button><button type="button" className="btn pri" disabled={locked || !changed || !text.trim()} onClick={() => void save()}>保存</button></div></>;
}

/** 网申表、普通网页上的一行：选中了文字，或者这一页同时写着岗位描述，就能收 */
export function CollectRow({ read, ...source }: PageSource & { read: JobPageRead | null }) {
  const { saving, error, collect } = useCollect(source, useMatch(undefined));
  const text = read?.jd ?? pickedOn(read);
  if (!text) return null;
  return <div className="pgr"><Line>{DOC}</Line><div><b>岗位描述</b><small>{read!.jd ? words(text) : `已选中 ${words(text)}`}</small>{error && <small role="alert" className="bad">{error}</small>}</div>
    <button type="button" className="r" disabled={saving} onClick={() => void collect()}>收进我的投递</button></div>;
}
/** 网申表上的一行：在同一页收进来以后，匹配度生成到哪了 */
export function MatchRow({ job, openMain }: { job: Job; openMain: OpenMain }) {
  const match = useMatch(job); const score = jobScore(job);
  const to = match.problem?.fix;
  const note = score !== null && isMatchV2(job.match) ? `${score}，${MATCH_VERDICT_LABELS[matchVerdict(score)].zh}` : match.working ? '正在分析' : match.problem?.text ?? '尚未生成';
  return <div className={`pgr${match.problem ? ' wrap' : ''}`}><Line>{DOC}</Line><div aria-live="polite"><b>匹配度</b><small>{note}</small></div>
    {isMatchV2(job.match) ? <a className="r" {...openMain({ page: 'job', jobId: job.id })}>查看详情</a>
      : to ? <a className="r" {...openMain({ page: to })}>{to === 'key' ? '前往设置' : '去导入'}</a>
        : !match.working && <button type="button" className="r" onClick={() => match.run(job.id)}>{match.problem ? '重试' : '生成匹配度'}</button>}</div>;
}
