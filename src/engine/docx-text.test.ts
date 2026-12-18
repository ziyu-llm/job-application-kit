import { expect, it } from 'vitest';
import { docxHtmlToLines, docxHtmlToText } from './docx-text';

it('Word 列表保留手打连字符，软回车和单元格各自分行，实体只解码一次', () => {
  const html = '<p>项目概览：用 &lt;tag&gt; &amp; 文本</p>'
    + '<ul><li><strong>-</strong>   数据清洗<br />  接着验收</li><li><p>运行测试</p></li></ul>'
    + '<table><tr><td><p>技能：SQL</p><p>Python</p></td><td><p>字面文本：&amp;lt;</p></td></tr></table>';

  expect(docxHtmlToText(html)).toBe([
    '项目概览：用 <tag> & 文本', '- 数据清洗', '接着验收', '- 运行测试', '技能：SQL', 'Python', '字面文本：&lt;',
  ].join('\n'));
});

it('连续加粗的短标签带冒号时分行，普通强调文字和列表内容不分行', () => {
  const html = '<p>相关课程：用<strong>Python</strong>做建模<strong>荣誉</strong><strong>奖项：</strong>奖学金</p>'
    + '<ul><li>清理订单<br />验证数据<strong>效果：</strong>每日报表</li></ul>';

  expect(docxHtmlToText(html)).toBe('相关课程：用Python做建模\n荣誉奖项：奖学金\n- 清理订单\n验证数据效果：每日报表');
});

it('每行记下加粗的字，和最后一个制表符后面推到右边的那一截（任务单 21）', () => {
  const html = '<p><strong>Ridgeview College</strong>\t\t<strong>Boise, ID</strong></p>'
    + '<p><strong>工具：</strong>R、SQL</p><p>一行没有加粗</p>';
  expect(docxHtmlToLines(html)).toEqual([
    { text: 'Ridgeview College Boise, ID', right: 'Boise, ID', bold: ['Ridgeview College', 'Boise, ID'] },
    { text: '工具：R、SQL', bold: ['工具：'] },
    { text: '一行没有加粗', bold: [] },
  ]);
});
