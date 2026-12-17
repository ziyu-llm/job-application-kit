// 我的资料：中文简历、英文简历、个人资料三个分页（v0.3 任务单 06）。旧网址 #form、#thoughts、#deep 打开个人资料并滚到对应那一块
import { useEffect, type ReactNode } from 'react';
import { FORM_INFO_KEYS, legacyView, MOVED_FORM_KEYS, normalizeProfile, setLegacyValue, type FormInfo, type Lang, type ManagerRoute, type Profile } from '../../contracts';
import { FormInfoPanel } from './FormInfoPanel';
import { DeepNotesPanel, ThoughtsPanel } from './ProfilePanels';
import { Problem } from './problem';
import './me.css';

type Link = (to: ManagerRoute) => { href: string; onClick: (event: React.MouseEvent) => void };
interface Props {
  route: ManagerRoute;
  lang: Lang;
  profile: Profile;
  onChange: (profile: Profile) => void;
  link: Link;
  /** 正在读取、识别简历，这时不能改 */
  busy: boolean;
  /** 删掉的内容带「撤销」 */
  onRemoved: (text: string, restore: (latest: Profile) => Profile) => void;
  error: string;
  navigate: (route: ManagerRoute) => void;
  /** 简历那一页 */
  resume: ReactNode;
}
const SPOT: Partial<Record<ManagerRoute['page'], string>> = { thoughts: 'me-thoughts', deep: 'me-deep' };

export function MePage({ route, lang, profile, onChange, link, busy, onRemoved, error, navigate, resume }: Props) {
  useEffect(() => { const id = SPOT[route.page]; if (id) document.getElementById(id)?.scrollIntoView?.({ block: 'start' }); }, [route]);
  const info = route.page !== 'resume';
  const tab = (label: string, to: ManagerRoute, on: boolean) => <a {...link(to)} aria-current={on ? 'page' : undefined}>{label}</a>;
  return <section aria-label="我的资料" className="me">
    <header className="top"><h1>我的资料</h1><span className="sub">数据仅存本机，自动保存</span></header>
    <div className="bar"><nav className="seg" aria-label="资料分页">
      {tab('中文简历', { page: 'resume', lang: 'zh' }, !info && lang === 'zh')}{tab('英文简历', { page: 'resume', lang: 'en' }, !info && lang === 'en')}{tab('个人资料', { page: 'form' }, info)}</nav>
      {info && busy && <span className="sub" role="status">正在识别简历，完成后可继续编辑。</span>}</div>
    {error && <Problem text={error} navigate={navigate} />}
    <fieldset disabled={busy}><legend className="sr-only">编辑我的资料</legend>{info ? <Info profile={profile} onChange={onChange} link={link} onRemoved={onRemoved} /> : resume}</fieldset>
  </section>;
}

function Info({ profile, onChange, link, onRemoved }: Pick<Props, 'profile' | 'onChange' | 'link' | 'onRemoved'>) {
  const total = FORM_INFO_KEYS.length;
  const info = legacyView(profile).formInfo ?? {};
  const filled = FORM_INFO_KEYS.filter(key => info[key]?.trim()).length;
  /** 外语、LinkedIn 存在条目里，改了哪项写哪项 */
  function edit(next: FormInfo) {
    let out = normalizeProfile(profile); const rest = { ...next };
    for (const key of MOVED_FORM_KEYS) { delete rest[key]; if ((next[key] ?? '') !== (info[key] ?? '')) out = setLegacyValue(out, `form.${key}`, next[key] ?? ''); }
    onChange({ ...out, formInfo: rest });
  }
  return <div className="doc">
    <aside className="toc" aria-label="填写进度">
      <a {...link({ page: 'form' })}>网申常用资料<span className="n">{filled} / {total} 项</span></a>
      <a {...link({ page: 'thoughts' })}>开放题<span className="n">{profile.thoughts.length} 道</span></a>
      <a {...link({ page: 'deep' })}>深度履历<span className="n">{profile.deepNotes.length} 段</span></a>
      <div className="pbar" role="progressbar" aria-label="网申常用资料填写进度" aria-valuenow={filled} aria-valuemin={0} aria-valuemax={total}><i style={{ width: `${filled / total * 100}%` }} /></div>
      {filled < total ? <button type="button" className="lnk" onClick={() => document.querySelector<HTMLElement>('#me-form .nil')?.focus()}>{total - filled} 项未填写</button> : <p className="sub">已全部填写</p>}
    </aside>
    <div className="docb">
      <FormInfoPanel value={info} onChange={edit} />
      <ThoughtsPanel profile={profile} onChange={onChange} onRemoved={onRemoved} />
      <DeepNotesPanel profile={profile} onChange={onChange} onRemoved={onRemoved} />
    </div></div>;
}
