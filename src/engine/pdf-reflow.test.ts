import { expect, it } from 'vitest';
import { reflowPdfPage, reflowPdfPageMarked } from './pdf-reflow';

const page = { left: 0, right: 340 };

function item(str: string, left: number, baseline: number, width: number, hasEOL = true, size = 10) {
  return { str, transform: [size, 0, 0, size, left, baseline], width, height: size, hasEOL };
}

it.each(['•', '●', '▪', '■', '◆', '\uF0B7', '\uF06C', '\uF0A7'])('保留新圆点的分段并将 %s 换成连字符', (bullet) => {
  const text = reflowPdfPage([
    item('Designed data pipelines', 40, 100, 135),
    item(bullet, 40, 85, 5, false),
    item(' Built a forecasting workflow', 50, 85, 125),
    item('for each store.', 50, 70, 70),
  ], { left: 0, right: 215 });
  expect(text).toBe('Designed data pipelines\n- Built a forecasting workflow for each store.');
});

it.each([40, 62])('独立圆点的续行可以顶格或对齐正文（x=%s）', (left) => {
  const text = reflowPdfPage([
    item('➢', 40, 100, 5, false, 8),
    item(' ', 45, 100, 3, false, 8),
    item('Designed data pipelines', 62, 100, 238),
    item('for each store.', left, 85, 70),
  ], page);
  expect(text).toBe('- Designed data pipelines for each store.');
});

it('日期和学校在一行，但右对齐造成的大段间距不算写满正文', () => {
  const text = reflowPdfPage([
    item('东湖大学', 40, 100, 40, false),
    item(' ', 80, 100, 160, false),
    item('2024.09 – 2026.06', 235, 100, 65),
    item('计算机技术 硕士', 40, 85, 80),
  ], page);
  expect(text).toBe('东湖大学 2024.09 – 2026.06\n计算机技术 硕士');
});

it('去掉拉宽的单字字距，保留多字词间的空格', () => {
  const text = reflowPdfPage([
    item('生 成 可 直 接 对 接 的 结 果 文 件 ：', 40, 100, 260),
    item('输出JSON报告；', 40, 85, 90),
    item('北岭大学 统计学 硕士', 40, 70, 110),
  ], page);
  expect(text).toBe('生成可直接对接的结果文件：输出JSON报告；\n北岭大学 统计学 硕士');
});

it('按基线识别未标 hasEOL 的接行，中英文之间不多加空格', () => {
  const text = reflowPdfPage([
    item('基于Python构建可集成的数据分析流程，包含', 40, 100, 260, false),
    item('ETL', 40, 85, 260),
    item('建设与自动化评估。', 40, 70, 90),
  ], page);
  expect(text).toBe('基于Python构建可集成的数据分析流程，包含ETL建设与自动化评估。');
});

it.each(['。', '；', ';'])('没有可见圆点时，写满一行但以 %s 结尾仍然分段', (punctuation) => {
  const text = reflowPdfPage([
    item(`完成订单数据清洗与分钟级入仓${punctuation}`, 40, 100, 260),
    item('配置异常监控与自动告警。', 40, 85, 140),
  ], page);
  expect(text).toBe(`完成订单数据清洗与分钟级入仓${punctuation}\n配置异常监控与自动告警。`);
});

it.each([
  ['- Designed data pipelines', 'for each store.', ' '],
  ['- 设计自动化管道并定时清洗', '订单数据。', ''],
])('顶格的连字符续行按语言接回：%s', (first, second, separator) => {
  const text = reflowPdfPage([
    item(first, 60, 100, 260),
    item(second, 60, 85, 65),
  ], { left: 20, right: 360 });
  expect(text).toBe(first + separator + second);
});

it('短简历的最长行离纸面右边距尚远，不能用它来判断写满', () => {
  const text = reflowPdfPage([
    item('Normal University', 40, 100, 160),
    item('Computer Science', 40, 85, 100),
  ], page);
  expect(text).toBe('Normal University\nComputer Science');
});

it.each([276, 324])('页边距不对称时根据重复行尾找右边界 %s，忽略并排字段', (rightEdge) => {
  const text = reflowPdfPage([
    item('电话：138-0000-2718 | 邮箱：xiao.lin@example.com', 40, 145, 293),
    item('相关课程：机器学习和数据库系统', 40, 130, rightEdge - 40),
    item('- 设计自动化管道并定时清洗', 40, 115, rightEdge - 44),
    item('订单数据。', 40, 100, 65),
    item('东湖大学', 40, 85, 40, false),
    item(' ', 80, 85, 220, false),
    item('2026.06', 300, 85, 33),
    item('编程语言：Python、SQL', 40, 70, rightEdge - 40.3),
  ], page);
  expect(text.split('\n')).toContain('- 设计自动化管道并定时清洗订单数据。');
  expect(text.split('\n')).toContain('东湖大学 2026.06');
});

it.each(['荣誉奖项：优秀毕业生', 'Honors: Outstanding Graduate', 'Tech stack: Python and SQL'])('新标签保持独立行：%s', (labeledLine) => {
  const text = reflowPdfPage([
    item('Courses: Linear Algebra, Econometrics, Investments', 40, 100, 260),
    item(labeledLine, 40, 85, 110),
  ], page);
  expect(text).toBe('Courses: Linear Algebra, Econometrics, Investments\n' + labeledLine);
});

it('冒号不在行首短标签后，仍按续行接回', () => {
  const text = reflowPdfPage([
    item('Aggregated records and documented', 40, 100, 260),
    item('the complete data pipeline: ingestion, cleanup, and validation.', 40, 85, 180),
  ], page);
  expect(text).toBe('Aggregated records and documented the complete data pipeline: ingestion, cleanup, and validation.');
});

it('左对齐、右边参差的段落：上一行剩的地方放不下下一行开头的词，就是自动折的行', () => {
  const text = reflowPdfPage([
    item('A curious statistics graduate who enjoys turning messy survey data into', 30, 100, 325),
    item('clear charts. Keen to help a small team ship careful analysis.', 30, 85, 250),
    item('Northfield University', 30, 70, 90),
    item('Statistics', 30, 55, 45),
  ], { left: 0, right: 400 });
  expect(text).toBe('A curious statistics graduate who enjoys turning messy survey data into clear charts. Keen to help a small team ship careful analysis.\nNorthfield University\nStatistics');
});

it('靠右对齐的那一截（地点、时间）单独记下；加粗的字按段记下（任务单 21）', () => {
  const bold = (str: string) => Array.from(str, () => true);
  const lines = reflowPdfPageMarked([
    { ...item('Ridgeview College', 40, 100, 80, false), bold: bold('Ridgeview College') },
    item(' ', 120, 100, 100, false),
    item('Boise, ID | 2024 – 2026', 220, 100, 80),
    { ...item('Tools:', 40, 85, 25, false), bold: bold('Tools:') },
    item(' R, Python', 65, 85, 50),
  ], page);
  expect(lines).toEqual([
    { text: 'Ridgeview College Boise, ID | 2024 – 2026', right: 'Boise, ID | 2024 – 2026', bold: ['Ridgeview College'] },
    { text: 'Tools: R, Python', bold: ['Tools:'] },
  ]);
});
