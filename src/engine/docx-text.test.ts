import { expect, it } from 'vitest';
import { docxHtmlToText } from './docx-text';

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
