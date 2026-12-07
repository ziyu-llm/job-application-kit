// 读 PDF 要把纸上折行的句子接回去（2026-11-23 产品负责人：「很多句话都断开了，英文简历也是一样……从根本出发把识别修好」）。
// 测试简历 resumes/wrap.{zh,en}.pdf 是虚构的，用同目录的 wrap.*.html 在 Chrome 里打印成 PDF：
// 两端对齐的长句会折行、有一行被拉宽（字距变大）、日期靠右、实习经历的圆点是画出来的（不是文字）、项目经历的圆点是打出来的「•」。
// 归属：Claude 写，codex-engine 让它变绿。不要用 -u 更新快照；觉得快照该变，先在群里 @ 规划者。
import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { createEngine } from '../../src/engine';

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href,
}));

const engine = createEngine({ apiKey: '' });

async function read(fileName: string) {
  const bytes = await readFile(new URL(`../fixtures/resumes/${fileName}`, import.meta.url));
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const lang = fileName.includes('.en.') ? 'en' : 'zh';
  return (await engine.extractResumeText({ data, fileName, lang })).text;
}

/** 每一行去掉行首的「- 」以后 */
const lines = (text: string) => text.split('\n').map((l) => l.trim().replace(/^- /, ''));
const compact = (s: string) => s.replace(/\s+/gu, '');

const zh = {
  // 每条经历必须是完整的一行，一字不差（中文和英文单词之间原文没有空格，读出来也不能有）
  sentences: [
    '气象数据接入与清洗：用Python与SQL编写定时同步任务，每小时汇总三百个站点的读数，统一时区和单位后写入仓库，保证气温、降水等常用字段十分钟内可查；',
    '读数校验与告警处理：为空值、跳变和重复上报设定阈值，异常读数自动进入待核对队列并通知值班同事，减少坏数据对日报和预测模型的干扰，让每天的汛情日报按时发出；',
    // 被拉宽的那一行：字中间不能有空格，并且和后面的句子接成一条
    '生成可直接对接的结果文件：按约定格式输出JSON结果文件，并另存一份可导入排班系统的表格，方便门店店长每周下载核对，有问题直接在表里批注；',
    '项目概览：基于Python构建门店客流预测流程，将天气、节假日和历史客流整理成统一特征表，按周输出各门店未来七天的客流预测与排班建议；',
    '技术栈：Python、pandas、LightGBM、SQLite、pytest、特征工程、滚动回测、JSON Schema 校验；',
    'SQL、Python、pandas、Spark、Airflow、Tableau、LightGBM、XGBoost、A/B 测试、统计推断、数据可视化、Linux、Git、Docker、英语（CET-6）',
  ],
  // 这些要各占一行，不能被接到上一行或下一行（只比较去掉空白后的内容）
  ownLines: ['林晓', '教育背景', '东湖大学2024.09–2026.06', '计算机技术硕士｜GPA3.7/4.0', '实习经历', '远帆科技2025.05–2025.11', '数据工程实习生', '项目经历', '门店客流预测系统2024.10–2025.01', '专业技能'],
  // 打出来的「•」统一成「- 」
  dashed: ['项目概览：', '技术栈：'],
};

const en = {
  sentences: [
    'Wrote scheduled sync jobs in Python and SQL that collect readings from 300 weather stations every hour, with time zone and unit checks that keep common fields such as temperature and rainfall queryable within ten minutes.',
    'Set thresholds for empty, jumping and repeated readings, routed suspicious readings to an on-call review and backfill process, keeping bad data out of the daily report, the weekly summary and the forecasting model.',
    'Built a weekly forecasting workflow in Python that combines weather, holidays and historical traffic into one feature table and outputs seven-day traffic forecasts and staffing suggestions for each store.',
    'Tech stack: Python, pandas, LightGBM, SQLite, pytest, feature engineering, rolling backtests and JSON Schema validation.',
    'SQL, Python, pandas, Spark, Airflow, Tableau, LightGBM, XGBoost, A/B testing, statistical inference, data visualization, Linux, Git, Docker',
  ],
  ownLines: ['XiaoLin', 'EDUCATION', 'DonghuUniversitySep2024–Jun2026', 'M.Eng.inComputerTechnology|GPA3.7/4.0', 'EXPERIENCE', 'YuanfanTechMay2025–Nov2025', 'DataEngineeringIntern', 'PROJECTS', 'StoreTrafficForecastingOct2024–Jan2025', 'SKILLS'],
  dashed: ['Built a weekly', 'Tech stack:'],
};

describe('PDF 折行的句子接回去', () => {
  for (const [lang, want] of Object.entries({ zh, en })) {
    it(`wrap.${lang}.pdf：每条经历是完整的一行`, async () => {
      const got = lines(await read(`wrap.${lang}.pdf`));
      for (const sentence of want.sentences) expect(got, sentence).toContain(sentence);
    });

    it(`wrap.${lang}.pdf：标题、学校、日期、职位各占一行，不被接到别的行上`, async () => {
      const got = lines(await read(`wrap.${lang}.pdf`)).map(compact);
      for (const line of want.ownLines) expect(got, line).toContain(line);
    });

    it(`wrap.${lang}.pdf：打出来的圆点统一成「- 」`, async () => {
      const raw = (await read(`wrap.${lang}.pdf`)).split('\n');
      for (const start of want.dashed) expect(raw.some((l) => l.startsWith(`- ${start}`)), start).toBe(true);
      expect(raw.join('\n')).not.toMatch(/[•●▪■◆]/u);
    });
  }

  it('wrap.zh.pdf：中文字之间不出现拉宽留下的空格', async () => {
    const text = await read('wrap.zh.pdf');
    expect(text).not.toMatch(/\p{Script=Han} \p{Script=Han} \p{Script=Han}/u);
  });
});

// 2026-11-23 第二轮：产品负责人的真简历导入后，「- 」开头、续行顶格的经历还是断的；
// 「相关课程：……投资学」恰好写到右边，下一行「荣誉奖项：……」被接了上去。
// resumes/dash.{zh,en}.pdf 照她的排版做（内容虚构）：手打「- 」不缩进、「学校 | 专业 | 学历 日期」一行、「标签：内容」的行。
const dash = {
  zh: {
    sentences: [
      '相关课程：时间序列分析，优化方法，算法设计，数据库原理，信息检索，深度学习，因果推断，云计算，计算机视觉，编译原理',
      '相关课程：会计学原理，货币银行学，高等数学，线性代数，随机过程与排队论，计量经济学，投资学',
      '荣誉奖项：江城师范大学三好学生，校级优秀志愿者，全国大学生统计建模大赛省三等奖',
      '气象数据接入与清洗：用Python与SQL编写定时同步任务，每小时汇总三百个站点的读数，统一时区和单位后写入仓库，保证气温、降水等常用字段十分钟内可查；',
      '读数校验与告警处理：为空值、跳变和重复上报设定阈值，异常读数自动进入待核对队列并通知值班同事，减少坏数据对日报和预测模型的干扰，让每天的汛情日报按时发出；',
      '报表整理：把常用查询整理成可复用的数据表与看板，供防汛小组每天早上查看汛情',
      '编程语言：Python、SQL、R',
      '数据工具：pandas、Spark、Airflow、Tableau、LightGBM、XGBoost、A/B 测试、统计推断、数据可视化、Linux、Git、Docker',
      '语言能力：英语（CET-6）',
    ],
    ownLines: ['林晓', '教育背景', '东湖大学|软件工程|硕士2024.09-2026.06', '江城师范大学|经济统计学|本科2019.09-2023.06', '实习经历', '远帆科技|数据工程实习生2025.05-2025.11', '专业技能'],
  },
  en: {
    sentences: [
      'Courses: Time Series Analysis, Optimization Methods, Algorithm Design, Database Principles, Information Retrieval, Deep Learning, Causal Inference, Compiler Principles',
      'Courses: Accounting, Money and Banking, Calculus, Linear Algebra, Econometrics, Investments',
      'Honors: Merit Student, Outstanding Volunteer, Provincial Third Prize in the College Statistical Modeling Contest',
      'Wrote scheduled sync jobs in Python and SQL that collect readings from 300 weather stations every hour, with time zone and unit checks that keep common fields queryable within ten minutes;',
      'Set thresholds for empty, jumping and repeated readings, routed suspicious readings to an on-call review and backfill process, keeping bad data out of the forecasting model;',
      'Turned common queries into reusable tables and dashboards that give the flood team a daily rainfall overview',
      'Languages: Python, SQL, R',
      'Tools: pandas, Spark, Airflow, Tableau, LightGBM, XGBoost, A/B testing, statistical inference, data visualization, Linux, Git, Docker',
    ],
    ownLines: ['XiaoLin', 'EDUCATION', 'DonghuUniversity|M.S.inSoftwareEngineering|Sep2024-Jun2026', 'JiangchengNormalUniversity|B.Ec.inEconomicStatistics|Sep2019-Jun2023', 'EXPERIENCE', 'YuanfanTech|DataEngineeringIntern|May2025-Nov2025', 'SKILLS'],
  },
};

describe('照产品负责人真简历排版做的 dash.*.pdf：手打「- 」续行顶格也要接上，「标签：」开头的新行不能被接走', () => {
  for (const [lang, want] of Object.entries(dash)) {
    it(`dash.${lang}.pdf：每条是完整的一行`, async () => {
      const got = lines(await read(`dash.${lang}.pdf`));
      for (const sentence of want.sentences) expect(got, sentence).toContain(sentence);
    });
    it(`dash.${lang}.pdf：学校、公司、小节名各占一行`, async () => {
      const got = lines(await read(`dash.${lang}.pdf`)).map(compact);
      for (const line of want.ownLines) expect(got, line).toContain(line);
    });
  }

  // 左右页边距不一样时也要接上（2026-11-23：只在左右边距严格相等时才接，边距差 5mm 就全断）。
  // dash-asym1 = 左 20mm 右 15mm，dash-asym2 = 左 15mm 右 22mm，内容和 dash.zh 一样（用 dash.zh.html 改 @page margin 打印）。
  for (const file of ['dash-asym1.zh.pdf', 'dash-asym2.zh.pdf']) {
    it(`${file}：左右边距不一样，每条照样是完整的一行`, async () => {
      const got = lines(await read(file));
      for (const sentence of dash.zh.sentences) expect(got, sentence).toContain(sentence);
      const own = got.map(compact);
      for (const line of dash.zh.ownLines) expect(own, line).toContain(line);
    });
  }
});

describe('原来那 6 份不折行的测试简历，读出来和改之前一字不差', () => {
  for (const id of ['algo', 'eng', 'data']) {
    for (const lang of ['zh', 'en']) {
      it(`${id}.${lang}.pdf`, async () => {
        // 快照是 2026-11-23 改之前的读法生成的
        await expect(await read(`${id}.${lang}.pdf`)).toMatchFileSnapshot(`../fixtures/resumes/expected/${id}.${lang}.pdf.txt`);
      });
    }
  }
});
