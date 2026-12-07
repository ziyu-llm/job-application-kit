// 拆字段：经历的 description 以简历原文为准（2026-11-23）。
// 纸面靠 description 每一行行首有没有「- 」来分 bullet 和普通段落（contracts 的 descriptionLines），
// 所以拆出来的 description 必须和原文那几行一字不差：一行还是一行，「- 」还在，「项目概览」「技术栈」这种不带「- 」的行也在、顺序不变。
// 模型抄的时候常把换行抄成空格、漏掉第一条前面的「- 」（查编造不看空白，照样通过），程序要按原文把它换回来，不能指望模型。
// 归属：Claude 写，codex-engine 让它变绿。模型是假的，不花钱。
import { describe, expect, it, vi } from 'vitest';
import { createEngine } from '../../src/engine';
import type { ResumeDoc } from '../../src/contracts';

const experience = [
  '- 气象数据接入与清洗：用Python与SQL编写定时同步任务，保证气温、降水等常用字段十分钟内可查；',
  '- 读数校验与告警处理：为空值、跳变和重复上报设定阈值，让每天的汛情日报按时发出；',
  '- 报表整理：把常用查询整理成可复用的数据表与看板，供防汛小组每天早上查看汛情。',
].join('\n');
const project = [
  '项目概览：基于Python构建门店客流预测流程，按周输出各门店未来七天的客流预测与排班建议',
  '技术栈：Python、pandas、LightGBM、SQLite、pytest、JSON Schema 校验',
  '- 生成可直接对接的结果文件：按约定格式输出JSON结果文件，方便门店店长每周下载核对；',
  '- 用测试守住每次改动的结果：用pytest给节假日、闭店和极端天气补上测试。',
].join('\n');
const text = [
  '林晓', '电话：138-0000-0000 | 邮箱：linxiao@example.com | 地址：上海',
  '实习经历', '远帆科技｜数据工程实习生 2025.05-2025.11', experience,
  '项目经历', '门店客流预测系统（GitHub: https://github.com/example/store-forecast）', project,
  '专业技能', '编程语言：Python、SQL、R',
].join('\n');
const resume: ResumeDoc = { lang: 'zh', text, origin: 'docx', fileName: 'list.zh.docx', warnings: [], importedAt: '2026-11-23T00:00:00.000Z' };

async function split(experienceValue: string, projectValue: string) {
  const fields = [
    { section: 'experience', index: 0, key: 'company', value: '远帆科技', quote: '远帆科技｜数据工程实习生 2025.05-2025.11' },
    { section: 'experience', index: 0, key: 'description', value: experienceValue, quote: experienceValue },
    { section: 'project', index: 0, key: 'name', value: '门店客流预测系统', quote: '门店客流预测系统（GitHub: https://github.com/example/store-forecast）' },
    { section: 'project', index: 0, key: 'description', value: projectValue, quote: projectValue },
  ];
  const model = vi.fn(async () => ({ stop_reason: 'end_turn' as const, content: [{ type: 'text' as const, text: JSON.stringify({ fields }) }] }));
  const out = await createEngine({ apiKey: '' }, { model }).splitFields(resume);
  const value = (section: string, key: string) => out.find((field) => field.section === section && field.key === key)?.value;
  return { out, model, experience: value('experience', 'description'), project: value('project', 'description'), company: value('experience', 'company') };
}

describe('拆字段：description 换回原文那几行', () => {
  it('模型照抄时，结果就是原文那几行', async () => {
    const got = await split(experience, project);
    expect(got.experience).toBe(experience);
    expect(got.project).toBe(project);
  });

  it('模型把换行抄成了空格：按原文换回一行一条', async () => {
    const got = await split(experience.replaceAll('\n', ' '), project.replaceAll('\n', ' '));
    expect(got.experience).toBe(experience);
    expect(got.project).toBe(project);
  });

  it('模型漏了第一条前面的「- 」：按原文补回来；项目概览前面本来没有「- 」，不能多加', async () => {
    const got = await split(experience.slice(2), project);
    expect(got.experience).toBe(experience);
    expect(got.project).toBe(project);
    expect(got.project!.startsWith('项目概览：')).toBe(true);
  });

  it('模型只抄了后两条 bullet（从行的中间开始是不会的，但可以从某一行开始）：从那一行的行首起，带上「- 」', async () => {
    const got = await split(experience.split('\n').slice(1).join('\n').slice(2), project);
    expect(got.experience).toBe(experience.split('\n').slice(1).join('\n'));
  });

  it('粘贴的文字里圆点是「• 」「· 」「* 」时一样：漏掉的第一条圆点按原文补回来（和 contracts 的列表符号是同一组）', async () => {
    for (const mark of ['• ', '· ', '* ']) {
      const pasted = experience.replaceAll('- ', mark);
      const model = vi.fn(async () => ({ stop_reason: 'end_turn' as const, content: [{ type: 'text' as const, text: JSON.stringify({ fields: [
        { section: 'experience', index: 0, key: 'description', value: pasted.slice(mark.length), quote: pasted.slice(mark.length) },
      ] }) }] }));
      const out = await createEngine({ apiKey: '' }, { model }).splitFields({ ...resume, origin: 'paste', fileName: undefined, text: text.replace(experience, pasted) });
      expect(out[0]?.value, mark).toBe(pasted);
    }
  });

  it('别的字段不动；quote 仍然包含 value', async () => {
    const got = await split(experience.replaceAll('\n', ' '), project);
    expect(got.company).toBe('远帆科技');
    for (const field of got.out) expect(field.quote.replace(/\s+/gu, ''), field.id).toContain(field.value.replace(/\s+/gu, ''));
  });

  it('告诉模型：description 要包含这段经历标题行下面的每一行，「项目概览」「技术栈」这种带标签的行也算，行首的「- 」照抄', async () => {
    const { model } = await split(experience, project);
    const system = (model.mock.calls[0] as unknown as [{ system: string }])[0].system;
    expect(system).toContain('description');
    expect(system).toContain('项目概览');
    expect(system).toContain('「- 」');
  });
});
