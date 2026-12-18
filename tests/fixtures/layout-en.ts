// 经历标题行照原简历摆的虚构英文简历（2026-12-17）：职位在上、公司和地点在下；学校和地点一行、学位和时间一行；技能带「- 」。
// 每句都是新写的。tests/contracts/layout.test.ts 和 scripts/try-tailor.mjs（纸面和 PDF 版式一样）用
import type { Lang, Profile, ProfileField } from '../../src/contracts';

export const f = (lang: Lang | 'shared', section: ProfileField['section'], index: number, key: string, value: string, quote = value): ProfileField => ({ id: `${lang}.${section}.${index}.${key}`, section, index, key, value, quote, lang });
export const profileOf = (lang: Lang, text: string, fields: ProfileField[]): Profile => ({ resumes: { [lang]: { lang, text, origin: 'pdf', warnings: [], importedAt: '' } }, thoughts: [], deepNotes: [], fields });

const EN = [
  'Noor Haddad',
  '555-0142 | noor.h@example.org',
  'Relevant Experience',
  'Field Data Assistant  Jun 2025 – Aug 2025',
  'Kestrel Water Trust  Tacoma, WA',
  '- Logged stream gauge readings twice a week',
  'Education',
  'Pinecrest College  Olympia, WA',
  'B.A. in Environmental Studies  Sep 2022 – May 2026',
  'Technical Skills',
  '- QGIS, R',
  '- Field sampling',
].join('\n');
export const layoutEn = profileOf('en', EN, [
  f('en', 'basic', 0, 'name', 'Noor Haddad'),
  f('shared', 'basic', 0, 'phone', '555-0142', '555-0142 | noor.h@example.org'),
  f('shared', 'basic', 0, 'email', 'noor.h@example.org', '555-0142 | noor.h@example.org'),
  f('en', 'experience', 0, 'title', 'Field Data Assistant', 'Field Data Assistant  Jun 2025 – Aug 2025'),
  f('en', 'experience', 0, 'start', 'Jun 2025', 'Field Data Assistant  Jun 2025 – Aug 2025'),
  f('en', 'experience', 0, 'end', 'Aug 2025', 'Field Data Assistant  Jun 2025 – Aug 2025'),
  f('en', 'experience', 0, 'company', 'Kestrel Water Trust', 'Kestrel Water Trust  Tacoma, WA'),
  f('en', 'experience', 0, 'location', 'Tacoma, WA', 'Kestrel Water Trust  Tacoma, WA'),
  f('en', 'experience', 0, 'description', '- Logged stream gauge readings twice a week'),
  f('en', 'education', 0, 'school', 'Pinecrest College', 'Pinecrest College  Olympia, WA'),
  f('en', 'education', 0, 'location', 'Olympia, WA', 'Pinecrest College  Olympia, WA'),
  f('en', 'education', 0, 'degree', 'B.A.', 'B.A. in Environmental Studies  Sep 2022 – May 2026'),
  f('en', 'education', 0, 'major', 'Environmental Studies', 'B.A. in Environmental Studies  Sep 2022 – May 2026'),
  f('en', 'education', 0, 'start', 'Sep 2022', 'B.A. in Environmental Studies  Sep 2022 – May 2026'),
  f('en', 'education', 0, 'end', 'May 2026', 'B.A. in Environmental Studies  Sep 2022 – May 2026'),
  f('en', 'skill', 0, 'skills', '- QGIS, R\n- Field sampling'),
]);

/** 中文：名称和时间一行、职位和地点一行（常见的国内模板）；「校园经历」那一行没认成经历，时间照原件靠右（任务单 22） */
const zhPlain = profileOf('zh', [
  '沈禾',
  '电话：139-0000-5521 | 邮箱：shenhe@example.com',
  '实习经历',
  '青梧数据 2025.07 – 2025.09',
  '数据分析实习生 杭州',
  '- 每周整理门店销量，给区域经理做对比表',
  '教育背景',
  '临川师范大学 2022.09 – 2026.06',
  '统计学 本科 南昌',
  '校园经历',
  '校广播站编辑部 2023.03 – 2024.06',
  '- 每周编两期午间节目的稿子',
].join('\n'), [
  f('zh', 'basic', 0, 'name', '沈禾'),
  f('shared', 'basic', 0, 'phone', '139-0000-5521', '电话：139-0000-5521 | 邮箱：shenhe@example.com'),
  f('shared', 'basic', 0, 'email', 'shenhe@example.com', '电话：139-0000-5521 | 邮箱：shenhe@example.com'),
  f('zh', 'experience', 0, 'company', '青梧数据', '青梧数据 2025.07 – 2025.09'),
  f('zh', 'experience', 0, 'start', '2025.07', '青梧数据 2025.07 – 2025.09'),
  f('zh', 'experience', 0, 'end', '2025.09', '青梧数据 2025.07 – 2025.09'),
  f('zh', 'experience', 0, 'title', '数据分析实习生', '数据分析实习生 杭州'),
  f('zh', 'experience', 0, 'location', '杭州', '数据分析实习生 杭州'),
  f('zh', 'experience', 0, 'description', '- 每周整理门店销量，给区域经理做对比表'),
  f('zh', 'education', 0, 'school', '临川师范大学', '临川师范大学 2022.09 – 2026.06'),
  f('zh', 'education', 0, 'start', '2022.09', '临川师范大学 2022.09 – 2026.06'),
  f('zh', 'education', 0, 'end', '2026.06', '临川师范大学 2022.09 – 2026.06'),
  f('zh', 'education', 0, 'major', '统计学', '统计学 本科 南昌'),
  f('zh', 'education', 0, 'degree', '本科', '统计学 本科 南昌'),
  f('zh', 'education', 0, 'location', '南昌', '统计学 本科 南昌'),
]);
const R = (right: string) => ({ right });
export const layoutZh: Profile = { ...zhPlain, resumes: { zh: { ...zhPlain.resumes.zh!, marks: [{}, {}, {}, R('2025.07 – 2025.09'), R('杭州'), {}, {}, R('2022.09 – 2026.06'), R('南昌'), {}, R('2023.03 – 2024.06'), {}] } } };
