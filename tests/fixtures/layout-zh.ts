// 照原简历的段和行排（ADR 0012，任务单 20）的虚构中文简历：获奖写在教育背景里、「实践经历」「科研经历」两段、
// 项目标题行带技术栈、技能和语言写在一起、有一行（爱好）没识别进条目。每句都是新写的。
// tests/contracts/resume-layout.test.ts 和 src/entrypoints/manager/TailorPage.test.tsx 用
import { f, profileOf } from './layout-en';

const ZH = [
  '程雨桐',
  '电话：139-0000-2468 | 邮箱：yutong.c@example.com',
  '教育背景',
  '临川理工大学 统计学 本科 2022.09 – 2026.06',
  'GPA 3.7/4.0 | 主修课程：回归分析、数据库原理',
  '荣誉奖项：校级一等奖学金，数学建模省赛二等奖',
  '实践经历',
  '社区图书角志愿者 2023.03 – 2023.12',
  '- 每周整理借阅登记，按月汇总给社区',
  '科研经历',
  '湖岸鸟类计数小程序 | Python、SQLite 2025.02 – 2025.06',
  '- 搭了记录表单，给 3 位同学一起用',
  '- 每晚自动汇总当天的计数',
  '专业技能',
  '编程：Python、SQL、R',
  '语言：英语（雅思 7.0），普通话（母语）',
  '爱好：长跑',
].join('\n');
const line = (text: string) => ZH.split('\n').find((l) => l.includes(text))!;
export const layoutZh = profileOf('zh', ZH, [
  f('zh', 'basic', 0, 'name', '程雨桐'),
  f('shared', 'basic', 0, 'phone', '139-0000-2468', line('电话')), f('shared', 'basic', 0, 'email', 'yutong.c@example.com', line('电话')),
  f('zh', 'education', 0, 'school', '临川理工大学', line('临川')), f('zh', 'education', 0, 'major', '统计学', line('临川')), f('zh', 'education', 0, 'degree', '本科', line('临川')),
  f('zh', 'education', 0, 'start', '2022.09', line('临川')), f('zh', 'education', 0, 'end', '2026.06', line('临川')),
  f('zh', 'education', 0, 'gpa', '3.7/4.0', line('GPA')), f('zh', 'education', 0, 'courses', '回归分析、数据库原理', line('GPA')),
  f('zh', 'award', 0, 'award', '校级一等奖学金', line('荣誉')), f('zh', 'award', 1, 'award', '数学建模省赛二等奖', line('荣誉')),
  f('zh', 'project', 0, 'name', '社区图书角志愿者', line('社区')), f('zh', 'project', 0, 'start', '2023.03', line('社区')), f('zh', 'project', 0, 'end', '2023.12', line('社区')),
  f('zh', 'project', 0, 'description', line('借阅')),
  f('zh', 'project', 1, 'name', '湖岸鸟类计数小程序', line('湖岸')), f('zh', 'project', 1, 'start', '2025.02', line('湖岸')), f('zh', 'project', 1, 'end', '2025.06', line('湖岸')),
  f('zh', 'project', 1, 'description', `${line('表单')}\n${line('每晚')}`),
  f('zh', 'skill', 0, 'skills', line('编程')),
  f('zh', 'language', 0, 'name', '英语', line('语言')), f('zh', 'language', 0, 'score', '雅思 7.0', line('语言')),
  f('zh', 'language', 1, 'name', '普通话', line('语言')), f('zh', 'language', 1, 'level', '母语', line('语言')),
]);
