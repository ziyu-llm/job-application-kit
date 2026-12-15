import type { ManagerRoute } from '../../contracts';

/** 刚装好时的两项设置，做完自动消失。here：现在就在那一页，不用再给按钮 */
export function SetupGuide({ hasKey, hasResume, here, navigate }: { hasKey: boolean; hasResume: boolean; here: ManagerRoute['page']; navigate: (route: ManagerRoute) => void }) {
  if (hasKey && hasResume) return null;
  const steps = [
    { done: hasKey, title: '填写 API key', text: '用于识别简历、生成匹配度和回答。', label: '填写', to: { page: 'key' } as const },
    { done: hasResume, title: '导入简历', text: '中文、英文至少导入一份，导入后自动识别内容。', label: '导入', to: { page: 'resume' } as const },
  ];
  const next = steps.findIndex(step => !step.done);
  return <section className="tile setup" aria-label="开始使用清单"><h3>开始使用前，请完成两项设置</h3><ol>{steps.map((step, i) => <li key={step.title} className={`row${step.done ? ' done' : ''}`}>
    <i aria-hidden="true">{step.done ? '✓' : i + 1}</i><div><b>{step.title}<span className="sr-only">{step.done ? '，已完成' : '，未完成'}</span></b><span className="sub">{step.text}</span></div>
    {!step.done && here !== step.to.page && <button type="button" className={`btn${i === next ? ' pri' : ''}`} onClick={() => navigate(step.to)}>{step.label}</button>}</li>)}</ol></section>;
}
