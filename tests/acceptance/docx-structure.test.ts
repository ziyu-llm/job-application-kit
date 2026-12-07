// 读 Word 要留住结构（2026-11-23 产品负责人：「项目概览和技术栈不能和后面的 bullet points 混在一起……原始简历里项目概览和技术栈都不是放在 bullet points 里的」）。
// 现在读 Word 只取纯文字：列表的圆点丢了（bullet 和普通段落分不出来）、软回车丢了（「投资学荣誉奖项」连成一行）、每段之间多一个空行、日期前一长串空格。
// 要求读出来的格式和读 PDF 一样：一段一行；列表项行首是「- 」；软回车另起一行；行内连续空白（含 Tab）压成一个空格、行首行尾空白去掉；没有空行。
// 测试简历 resumes/list.{zh,en}.docx 是虚构的，用同目录 make-list-docx.py 生成，结构照她真简历的 Word。
// 归属：Claude 写，codex-engine 让它变绿。
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { createEngine } from '../../src/engine';

const engine = createEngine({ apiKey: '' });

async function extract(fileName: string) {
  const bytes = await readFile(new URL(`../fixtures/resumes/${fileName}`, import.meta.url));
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return engine.extractResumeText({ data, fileName, lang: fileName.includes('.en.') ? 'en' : 'zh' });
}
const readDocx = async (fileName: string) => (await extract(fileName)).text;

const LIST_ZH = [
  '林晓',
  '电话：138-0000-0000 | 邮箱：linxiao@example.com | 地址：上海',
  '教育背景',
  '东湖大学｜软件工程｜硕士 2024.09-2026.06',
  '相关课程：时间序列分析，优化方法，算法设计，数据库原理，信息检索，深度学习，因果推断，编译原理',
  '江城师范大学｜经济统计学｜本科 2019.09-2023.06',
  '相关课程：会计学原理，货币银行学，高等数学，线性代数，随机过程与排队论，计量经济学，投资学',
  '荣誉奖项：江城师范大学三好学生，校级优秀志愿者，全国大学生统计建模大赛省三等奖',
  '实习经历',
  '远帆科技｜数据工程实习生 2025.05-2025.11',
  '- 气象数据接入与清洗：用Python与SQL编写定时同步任务，每小时汇总三百个站点的读数，统一时区和单位后写入仓库，保证气温、降水等常用字段十分钟内可查；',
  '- 读数校验与告警处理：为空值、跳变和重复上报设定阈值，异常读数自动进入待核对队列并通知值班同事，减少坏数据对日报和预测模型的干扰，让每天的汛情日报按时发出；',
  '- 报表整理：把常用查询整理成可复用的数据表与看板。效果：供防汛小组每天早上查看汛情。',
  '项目经历',
  '门店客流预测系统（GitHub: https://github.com/example/store-forecast）',
  '项目概览：基于Python构建门店客流预测流程，将天气、节假日和历史客流整理成统一特征表，按周输出各门店未来七天的客流预测与排班建议',
  '技术栈：Python、pandas、LightGBM、SQLite、pytest、特征工程、滚动回测、JSON Schema 校验',
  '- 生成可直接对接的结果文件：按约定格式输出JSON结果文件，并另存一份可直接导入排班系统的表格，方便门店店长每周下载核对；',
  '- 用测试守住每次改动的结果：写了一键运行的示例脚本，用pytest给节假日、闭店和极端天气补上测试，避免改模型时把旧结果改坏。',
  '专业技能',
  '编程语言：Python、SQL、R',
  '数据工具：pandas、Spark、Airflow、Tableau',
  '语言能力：英语（CET-6）',
];

const LIST_EN = [
  'Xiao Lin',
  'Phone: +86 138-0000-0000 | Email: linxiao@example.com | Shanghai, China',
  'EDUCATION',
  'Donghu University Shanghai, China',
  'M.Sc. in Software Engineering, GPA: 3.7 09/2024-06/2026',
  'Courses: Time Series Analysis, Optimization Methods, Causal Inference',
  'Honors: Merit Student, Provincial Third Prize in Statistical Modeling',
  'PROFESSIONAL EXPERIENCE',
  'Yuanfan Tech | Data Engineering Intern Shanghai, China | 05/2025-11/2025',
  '- Wrote scheduled sync jobs in Python and SQL that collect readings from 300 weather stations every hour, with time zone and unit checks that keep common fields queryable within ten minutes.',
  '- Set thresholds for empty, jumping and repeated readings, routed suspicious readings to an on-call review and backfill process.',
  'PROJECT EXPERIENCE',
  'Store Traffic Forecasting 10/2024-01/2025',
  'Overview: A weekly forecasting workflow in Python that combines weather, holidays and historical traffic into one feature table.',
  'Tech stack: Python, pandas, LightGBM, SQLite, pytest',
  '- Exported JSON result files that the scheduling system can import directly.',
  '- Added pytest cases for holidays, store closures and extreme weather.',
  'SKILLS',
  'Languages: Python, SQL, R',
  'Tools: pandas, Spark, Airflow, Tableau',
];

describe('读 Word：列表项带「- 」，普通段落不带，软回车另起一行，一段一行', () => {
  it('list.zh.docx 读出来逐行一字不差', async () => {
    expect((await readDocx('list.zh.docx')).split('\n')).toEqual(LIST_ZH);
  });

  it('list.en.docx 读出来逐行一字不差', async () => {
    expect((await readDocx('list.en.docx')).split('\n')).toEqual(LIST_EN);
  });

  // 第三轮复验：真 Word 里「…投资学」和「荣誉奖项：…」在同一个段落、中间没有换行，「荣誉奖项」是加粗的。
  // 规则：普通段落（不是列表项）中间出现「加粗的短标签 + 冒号」（冒号本身加不加粗都算），从标签起另起一行。
  // 列表项里的加粗标签（「效果：」）、不带冒号的加粗词（「Python」）不另起行。list.zh.docx 已经照这个改了。
  it('普通段落中间的加粗标签另起一行，列表项里的不拆', async () => {
    const got = (await readDocx('list.zh.docx')).split('\n');
    expect(got).toContain('相关课程：会计学原理，货币银行学，高等数学，线性代数，随机过程与排队论，计量经济学，投资学');
    expect(got).toContain('荣誉奖项：江城师范大学三好学生，校级优秀志愿者，全国大学生统计建模大赛省三等奖');
    expect(got.filter((line) => line.includes('效果：'))).toEqual(['- 报表整理：把常用查询整理成可复用的数据表与看板。效果：供防汛小组每天早上查看汛情。']);
    expect(got.filter((line) => line.includes('Python构建'))).toHaveLength(1);
  });

  // mammoth 的「Unrecognised paragraph style」「An unrecognised element was ignored」是英文的样式提示，
  // 用户看不懂也用不上（真简历导入后「导入记录」里会出现 3 条），不要放进 warnings。
  it('Word 自定义样式的英文提示不进 warnings', async () => {
    expect((await extract('list.zh.docx')).warnings).toEqual([]);
  });

  // 原来 6 份 Word 测试简历里没有列表、软回车、表格，字不能变，只是不再有空行和多余空白
  for (const id of ['algo', 'eng', 'data']) {
    for (const lang of ['zh', 'en']) {
      it(`${id}.${lang}.docx：字和原来一样，只少了空行`, async () => {
        const text = await readDocx(`${id}.${lang}.docx`);
        await expect(text).toMatchFileSnapshot(`../fixtures/resumes/expected/${id}.${lang}.docx.txt`);
        expect(text).not.toMatch(/\n\s*\n|[ \t]{2,}|^[ \t]|[ \t]$/mu);
      });
    }
  }
});
