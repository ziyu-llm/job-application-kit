// 读 PDF 第三轮（2026-11-23 产品负责人：「前面的 bullet point 还是没有拆解到正常状态，每一段、每个句子都是断开的」）。
// 前两轮照截图猜的排版是错的。Word 导出的 PDF 实际是：
//   - 圆点是单独的一小块字，贴着左边距（x=36）；正文从 x≈56 开始，折行后的续行也从 x≈56 开始（悬挂缩进，约 2 个字宽）。
//     现在续行最多只认 1.75 个字的缩进，所以每一条 bullet 都断成两三行。
//   - 中文版的圆点是小一号的「•」；英文版的圆点用符号字体，读出来是 U+009F 这种不认识的字符，现在原样留在了行首。
// 下面每一块字的位置（x、右端、基线 y、字号、hasEOL）都按 Word 导出的 PDF 填，文字是虚构的林晓。
// Word 导出的 PDF 里：折行的那一行最后一块 hasEOL=true；一段的最后一行 hasEOL=false，下一段开头先来一块空字符串、hasEOL=true。
import { describe, expect, it } from 'vitest';
import { reflowPdfPage } from '../../src/engine/pdf-reflow';

type Piece = [str: string, x: number, right: number, opts?: { y?: number; size?: number; eol?: boolean }];

class Page {
  items: { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }[] = [];
  constructor(private size: number) {}
  /** 同一条基线上的几块字 */
  row(y: number, ...pieces: Piece[]) {
    for (const [str, x, right, opts = {}] of pieces) {
      const size = opts.size ?? this.size;
      this.items.push({ str, transform: [size, 0, 0, size, x, opts.y ?? y], width: right - x, height: size, hasEOL: opts.eol ?? false });
    }
    return this;
  }
  /** 新的一段开头，Word 导出的 PDF 会先出一块空字符串 */
  gap(y: number, size = this.size) {
    return this.row(y, ['', 36, 36, { size, eol: true }]);
  }
}

const lines = (text: string) => text.split('\n').filter((line) => line.trim());

describe('圆点贴左边、正文悬挂缩进 2 个字的 bullet，折行要接上（中文，位置照 Word 导出的 PDF）', () => {
  const dot = (page: Page, y: number, ...rows: [string, number][]) => {
    page.gap(y, 7.4).row(y, ['•', 36, 39.4, { size: 7.4 }], [' ', 39.4, 41.6, { size: 7.4 }]);
    rows.forEach(([str, right], index) => {
      const last = index === rows.length - 1;
      // 第一行字号 9.9、基线比圆点高 0.2；续行字号 10.1（Word 导出的 PDF 就是这样差一点）
      page.row(y + 0.2 - index * 15.3, [str, 55.9, right, { size: index ? 10.1 : 9.9, eol: !last }]);
    });
  };
  const page = new Page(10.4);
  page.row(765.3, ['教育背景', 36, 78.7, { eol: true }])
    .row(750.4, ['东湖大学｜软件工程｜硕士', 36, 210.8], [' ', 210.8, 238.8], ['2024.09-2026.06', 473.5, 563.6, { eol: true }])
    .row(735.5, ['相关课程：时间序列分析，优化方法，算法设计，数据库原理，信息检索，深度学习，因果推断，编译原理', 36, 539.7])
    .gap(720.6)
    .row(720.6, ['江城师范大学｜经济统计学｜本科', 36, 178.1], [' ', 178.1, 205.9], ['2019.09-2023.06', 472.2, 562.3, { eol: true }])
    // 这一行恰好写到右边界，下一行「荣誉奖项：」不能被接上来
    .row(705.8, ['相关课程：会计学原理，货币银行学，高等数学，线性代数，随机过程与排队论，计量经济学，', 36, 437.7],
      ['C', 437.4, 444.4, { y: 705.6, size: 10.6 }], [' ', 444.4, 444.6, { y: 705.6, size: 10.6 }], ['语言程序设计，投资学', 446.7, 559.8, { y: 705.6, size: 10.6, eol: true }])
    .row(689.4, ['荣誉奖项：江城师范大学三好学生，校级优秀志愿者，全国大学生统计建模大赛省三等奖', 36, 509.4, { eol: true }])
    .row(670.0, ['实习经历', 36, 78.7, { eol: true }])
    .row(652.5, ['远帆科技｜数据工程实习生', 36, 173.6], [' ', 173.6, 202.0], ['2025.05-2025.11', 473.0, 563.1]);
  dot(page, 637.2,
    ['气象数据接入与清洗：用Python与SQL编写定时同步任务，每小时汇总三百个站点的读数，统一时区和单位后写入仓', 559.5],
    ['库，保证气温、降水等常用字段十分钟内可查；', 446.0]);
  dot(page, 605.3,
    ['读数校验与告警处理：为空值、跳变和重复上报设定阈值，异常读数自动进入待核对队列并通知值班同事，减', 559.5],
    ['少坏数据对日报和预测模型的干扰，让每天的汛情日报按时发出；', 346.5]);
  dot(page, 573.1, ['报表整理：把常用查询整理成可复用的数据表与看板，供防汛小组每天早上查看汛情。', 486.0]);
  page.gap(540.6).row(540.6, ['项目经历', 36, 78.7, { eol: true }])
    .row(523.1, ['门店客流预测系统（GitHub: https://github.com/example/store-forecast）', 36, 486.0])
    // 「项目概览」「技术栈」不是 bullet：顶格写，折行后续行也顶格
    .gap(508.0).row(508.0, ['项目概览：', 36.1, 87.8])
    .row(507.8, ['基于Python构建门店客流预测流程，将天气、节假日和历史客流整理成统一特征表，按周输出各门', 87.8, 559.5, { size: 10.1, eol: true }])
    .row(492.7, ['店未来七天的客流预测与排班建议', 36.1, 381.2, { size: 10.1 }])
    .gap(476.1).row(476.1, ['技术栈：', 36.1, 77.3])
    .row(475.9, ['Python、pandas、LightGBM、SQLite、pytest、特征工程、滚动回测、JSON', 77.3, 559.5, { size: 10.1, eol: true }])
    .row(460.8, ['Schema 校验', 36.1, 96.2, { size: 10.1 }]);
  dot(page, 443.8,
    ['生成可直接对接的结果文件：按约定格式输出JSON结果文件，并另存一份可直接导入排班系统的表格', 559.5],
    ['（兼容常见表格软件，支持新增和更新两种写入方式），方便门店店长每周下载核对，也方便运营同事', 559.5],
    ['直接下载使用；', 126.0]);
  dot(page, 396.6,
    ['用测试守住每次改动的结果：写了一键运行的示例脚本，用pytest给节假日、闭店和极端天', 559.5],
    ['气补上测试，避免改模型时把旧结果改坏。', 216.0]);
  page.gap(362.9).row(362.9, ['专业技能', 36, 78.7, { eol: true }])
    .row(345.8, ['编程语言：Python、SQL、R', 36.1, 160.0])
    .gap(330.6).row(330.6, ['语言能力：英语（CET-6）', 36.1, 150.0]);

  const got = lines(reflowPdfPage(page.items, { left: 0, right: 595.44 }));

  it('每条 bullet 是完整的一行，开头是「- 」', () => {
    for (const sentence of [
      '- 气象数据接入与清洗：用Python与SQL编写定时同步任务，每小时汇总三百个站点的读数，统一时区和单位后写入仓库，保证气温、降水等常用字段十分钟内可查；',
      '- 读数校验与告警处理：为空值、跳变和重复上报设定阈值，异常读数自动进入待核对队列并通知值班同事，减少坏数据对日报和预测模型的干扰，让每天的汛情日报按时发出；',
      '- 报表整理：把常用查询整理成可复用的数据表与看板，供防汛小组每天早上查看汛情。',
      '- 生成可直接对接的结果文件：按约定格式输出JSON结果文件，并另存一份可直接导入排班系统的表格（兼容常见表格软件，支持新增和更新两种写入方式），方便门店店长每周下载核对，也方便运营同事直接下载使用；',
      '- 用测试守住每次改动的结果：写了一键运行的示例脚本，用pytest给节假日、闭店和极端天气补上测试，避免改模型时把旧结果改坏。',
    ]) expect(got, sentence).toContain(sentence);
  });

  it('「项目概览」「技术栈」各是完整的一行，前面不加「- 」，也不和 bullet 接在一起', () => {
    expect(got).toContain('项目概览：基于Python构建门店客流预测流程，将天气、节假日和历史客流整理成统一特征表，按周输出各门店未来七天的客流预测与排班建议');
    expect(got).toContain('技术栈：Python、pandas、LightGBM、SQLite、pytest、特征工程、滚动回测、JSON Schema 校验');
  });

  it('整页读出来一共 20 行，顺序不变，别的行不被接走', () => {
    expect(got.map((line) => line.replace(/\s+/gu, ''))).toEqual([
      '教育背景',
      '东湖大学｜软件工程｜硕士2024.09-2026.06',
      '相关课程：时间序列分析，优化方法，算法设计，数据库原理，信息检索，深度学习，因果推断，编译原理',
      '江城师范大学｜经济统计学｜本科2019.09-2023.06',
      '相关课程：会计学原理，货币银行学，高等数学，线性代数，随机过程与排队论，计量经济学，C语言程序设计，投资学',
      '荣誉奖项：江城师范大学三好学生，校级优秀志愿者，全国大学生统计建模大赛省三等奖',
      '实习经历',
      '远帆科技｜数据工程实习生2025.05-2025.11',
      expect.stringMatching(/^-气象数据接入与清洗：.*十分钟内可查；$/u),
      expect.stringMatching(/^-读数校验与告警处理：.*按时发出；$/u),
      expect.stringMatching(/^-报表整理：.*查看汛情。$/u),
      '项目经历',
      '门店客流预测系统（GitHub:https://github.com/example/store-forecast）',
      expect.stringMatching(/^项目概览：.*排班建议$/u),
      expect.stringMatching(/^技术栈：.*Schema校验$/u),
      expect.stringMatching(/^-生成可直接对接的结果文件：.*下载使用；$/u),
      expect.stringMatching(/^-用测试守住每次改动的结果：.*旧结果改坏。$/u),
      '专业技能',
      '编程语言：Python、SQL、R',
      '语言能力：英语（CET-6）',
    ]);
  });
});

describe('英文版：圆点是符号字体，读出来是 U+009F；正文悬挂缩进（位置照 Word 导出的 PDF）', () => {
  const build = (glyph: string) => {
    const page = new Page(10.6);
    const dot = (y: number, ...rows: [string, number][]) => {
      page.gap(y).row(y, [glyph, 36, 40.8], [' ', 40.8, 42.4]);
      rows.forEach(([str, right], index) => page.row(y - index * 13.9, [str, 57.0, right, { eol: index < rows.length - 1 }]));
    };
    page.row(770.6, ['EDUCATION', 36, 100.2, { eol: true }])
      .row(756.7, ['Donghu University', 36, 122.4], [' ', 122.4, 151.8], ['Shanghai, China', 487.4, 559.4])
      .gap(742.8).row(742.8, ['M.Sc. in Software Engineering, GPA: 3.7', 36, 266.5], [' ', 266.5, 287.4], ['09/2024-06/2026', 487.0, 559.3])
      .gap(728.9).row(728.9, ['Courses:', 36, 75.7], [' ', 75.7, 75.9], ['Time Series Analysis, Optimization Methods, Information Retrieval, Cloud Computing, Causal Inference', 78.3, 547.5])
      .gap(658.8).row(658.8, ['PROFESSIONAL EXPERIENCE', 36, 188.7, { eol: true }])
      .row(643.2, ['Yuanfan Tech |', 36, 104.7], [' ', 104.7, 104.9], ['Data Engineering Intern', 107.2, 215.1], [' ', 215.1, 238.9],
        ['Shanghai, China |', 401.3, 485.3], [' ', 485.3, 485.5], ['05/2025-11/2025', 487.7, 559.3]);
    dot(629.0,
      ['Wrote scheduled sync jobs in Python and SQL that collect readings from 300 weather stations every hour, with', 559.3],
      ['time zone and unit checks that keep common fields such as temperature and rainfall queryable within ten minutes,', 559.3],
      ['supporting the daily flood report.', 385.3]);
    dot(587.0,
      ['Set thresholds for empty, jumping and repeated readings, routed suspicious readings to an on-call review and backfill', 559.5],
      ['process, keeping bad data out of the daily report and the forecasting model.', 459.2]);
    dot(559.2, ['Turned common queries into reusable tables and dashboards that give the flood team a daily overview.', 470.0]);
    page.gap(531.4).row(531.4, ['SKILLS', 36, 76.5, { eol: true }]);
    dot(517.5,
      ['Analytics: Python (Polars/SciPy), PostgreSQL (CTEs), Time Series (ARIMA/Prophet', 559.3],
      ['Forecasting), Geospatial Analysis (GeoPandas), Dashboards (Superset), dbt Models', 398.0]);
    // 行首是只有一个字母的单词，不是圆点
    page.gap(489.7).row(489.7, ['A', 36, 43.6], [' ', 43.6, 46.2], ['brief note: available from June 2026.', 46.2, 212.0]);
    return lines(reflowPdfPage(page.items, { left: 0, right: 595.2 }));
  };

  // U+009F 是 Word 符号字体圆点读出来的；后面几个是别的模板常用的圆点，读法应该是同一条规则，不是只认这一个字符
  for (const glyph of ['\u009f', '', '➢', '○', '–']) {
    it(`圆点读出来是 U+${glyph.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}：统一成「- 」，三行的 bullet 接成一行`, () => {
      const got = build(glyph);
      expect(got).toEqual([
        'EDUCATION',
        expect.stringMatching(/^Donghu University\s+Shanghai, China$/u),
        expect.stringMatching(/^M\.Sc\. in Software Engineering, GPA: 3\.7\s+09\/2024-06\/2026$/u),
        'Courses: Time Series Analysis, Optimization Methods, Information Retrieval, Cloud Computing, Causal Inference',
        'PROFESSIONAL EXPERIENCE',
        expect.stringMatching(/^Yuanfan Tech \| Data Engineering Intern\s+Shanghai, China \| 05\/2025-11\/2025$/u),
        '- Wrote scheduled sync jobs in Python and SQL that collect readings from 300 weather stations every hour, with time zone and unit checks that keep common fields such as temperature and rainfall queryable within ten minutes, supporting the daily flood report.',
        '- Set thresholds for empty, jumping and repeated readings, routed suspicious readings to an on-call review and backfill process, keeping bad data out of the daily report and the forecasting model.',
        '- Turned common queries into reusable tables and dashboards that give the flood team a daily overview.',
        'SKILLS',
        '- Analytics: Python (Polars/SciPy), PostgreSQL (CTEs), Time Series (ARIMA/Prophet Forecasting), Geospatial Analysis (GeoPandas), Dashboards (Superset), dbt Models',
        'A brief note: available from June 2026.',
      ]);
      expect(got.join('\n')).not.toContain(glyph);
    });
  }
});

// 第三轮复验（2026-11-23）：有一条 bullet 的第一行恰好以「；」结尾并写到右边界，续行没接上。
// 悬挂缩进本身就说明了归属：续行从圆点后面正文的位置开始、自己没有圆点，就一定还是这一条，
// 不管上一行是不是以「；」「。」结尾。顶格的普通段落没有这个信号，照旧遇到句末标点就不接。
describe('悬挂缩进的 bullet：某一行恰好以「；」「。」结尾并写满，续行也要接上', () => {
  const page = new Page(10.4);
  const dot = (y: number, ...rows: [string, number][]) => {
    page.gap(y, 7.4).row(y, ['•', 36, 39.4, { size: 7.4 }], [' ', 39.4, 41.6, { size: 7.4 }]);
    rows.forEach(([str, right], index) => page.row(y + 0.2 - index * 15.3, [str, 55.9, right, { size: index ? 10.1 : 9.9, eol: index < rows.length - 1 }]));
  };
  page.row(540.6, ['实习经历', 36, 78.7, { eol: true }]);
  dot(525.4,
    ['借阅数据整理：汇总2025年全校图书馆借阅记录，完成读者类别、所在院系、图书分类等常用字段核对与统一；', 559.5],
    ['建立按周更新的借阅数据表，支持学期借阅报告和热门书目推荐，减少馆员手工统计；', 446.5]);
  dot(493.4,
    ['读者留言分析：对3万条读者留言做文本清洗、分词与情感分析，归纳座位、开放时间、空调温度等多类', 559.5],
    ['反馈并画成趋势图，推动两个阅览室调整开放时段，读者满意度调查评分提升约9%，相关脚本已写好说明。', 559.5],
    ['后续由馆员团队接手维护。', 176.0]);
  dot(446.2, ['推荐书目规则优化：搭建按专业分组的推荐框架；', 250.0]);
  dot(430.9, ['协助整理周报。', 126.0]);
  // 顶格的普通段落：上一行以「。」结尾并写满，下一行顶格，不接
  page.gap(413.9).row(413.9, ['补充说明：以上数据均来自公开数据集并已做脱敏处理，完整流程可以在面试时现场演示，也可以回答实现细节。', 36.1, 559.5, { size: 10.1, eol: true }])
    .row(398.8, ['作品集见个人主页', 36.1, 117.0, { size: 10.1 }]);

  it('读出来是 7 行', () => {
    expect(lines(reflowPdfPage(page.items, { left: 0, right: 595.44 }))).toEqual([
      '实习经历',
      '- 借阅数据整理：汇总2025年全校图书馆借阅记录，完成读者类别、所在院系、图书分类等常用字段核对与统一；建立按周更新的借阅数据表，支持学期借阅报告和热门书目推荐，减少馆员手工统计；',
      '- 读者留言分析：对3万条读者留言做文本清洗、分词与情感分析，归纳座位、开放时间、空调温度等多类反馈并画成趋势图，推动两个阅览室调整开放时段，读者满意度调查评分提升约9%，相关脚本已写好说明。后续由馆员团队接手维护。',
      '- 推荐书目规则优化：搭建按专业分组的推荐框架；',
      '- 协助整理周报。',
      '补充说明：以上数据均来自公开数据集并已做脱敏处理，完整流程可以在面试时现场演示，也可以回答实现细节。',
      '作品集见个人主页',
    ]);
  });
});

// 2026-12-17：英文简历里，行尾是「minute-」、下一行接「level」，接起来成了「minute- level」。
// 行尾的连字符是词的一部分（复合词折在连字符后面），接的时候不加空格；行尾是「client-」、下一行是「and …」这种省略式写法才留空格。
describe('英文 bullet 折在连字符后面，接起来不多出空格', () => {
  const page = new Page(10.5);
  const dot = (y: number, ...rows: [string, number][]) => {
    page.gap(y).row(y, ['•', 36, 39.4], [' ', 39.4, 41.6]);
    rows.forEach(([str, right], index) => page.row(y - index * 14, [str, 55.9, right, { eol: index < rows.length - 1 }]));
  };
  page.row(560, ['WORK EXPERIENCE', 36, 140, { eol: true }]);
  dot(545,
    ['Tracked river gauge readings and rainfall totals for the district flood desk, building hourly summaries on minute-', 559.5],
    ['level sensor data to flag unusual rises before the morning briefing.', 380]);
  dot(517,
    ['Prepared weekly notes for the district office and the volunteer teams, writing both office- and volunteer-', 559.5],
    ['facing summaries in plain language.', 230]);
  dot(489,
    ['Kept the station list current for the regional office, the county office, and the volunteer teams, sorting short-', 559.5],
    ['and long-term gauges into separate sheets.', 260]);

  it('复合词接成一个词，省略式写法留空格', () => {
    expect(lines(reflowPdfPage(page.items, { left: 0, right: 595.44 }))).toEqual([
      'WORK EXPERIENCE',
      '- Tracked river gauge readings and rainfall totals for the district flood desk, building hourly summaries on minute-level sensor data to flag unusual rises before the morning briefing.',
      '- Prepared weekly notes for the district office and the volunteer teams, writing both office- and volunteer-facing summaries in plain language.',
      '- Kept the station list current for the regional office, the county office, and the volunteer teams, sorting short- and long-term gauges into separate sheets.',
    ]);
  });
});
