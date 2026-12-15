import type { ManagerRoute } from '../../contracts';

/** 出错以后去哪补：缺 key、key 不对去设置，没有简历去我的资料。别的错误（断网、额度用完）重试就行，没有要去的地方 */
export function fixFor(text: string): { label: string; to: ManagerRoute } | null {
  if (/API key|权限/.test(text)) return { label: '前往设置', to: { page: 'key' } };
  if (/导入.{0,6}简历|简历.{0,4}导入/.test(text)) return { label: '导入简历', to: { page: 'resume' } };
  return null;
}

/** 一条出错提示，能补的带上按钮 */
export function Problem({ text, navigate }: { text: string; navigate: (route: ManagerRoute) => void }) {
  const fix = fixFor(text);
  return <p role="alert" className="fail">{text}{fix && <button type="button" className="lnk" onClick={() => navigate(fix.to)}>{fix.label}</button>}</p>;
}
