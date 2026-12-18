import { expect, it } from 'vitest';
import type { Job } from '../contracts';
import { collectedOn, pageKey, sameJd } from './jobs';

const job: Job = { id: 'old', company: '', role: '', lang: 'zh', jd: { id: 'jd:old', kind: 'jd', lang: 'zh', url: 'https://example.com/job', text: '熟悉 React 和 TypeScript' }, stage: 'collected', createdAt: '', interviewNotes: [] };
const LONG = ['岗位职责', '负责园区导览机器人的语音识别服务', '和产品同事一起设计评测集', '任职要求', '熟悉 Python，做过语音方向的课程项目'];
it('网址只差来源参数、结尾斜杠、页内锚点的算同一页；# 后面是岗位编号的、参数是岗位编号的不算', () => {
  expect(pageKey('https://www.example.com/jobs/1/?utm_source=x&gh_src=abc#apply')).toBe(pageKey('https://example.com/jobs/1'));
  expect(pageKey('https://example.com/a#/job/1?from=qr')).toBe(pageKey('https://example.com/a#/job/1'));
  expect(pageKey('https://example.com/a#/job/1')).not.toBe(pageKey('https://example.com/a#/job/2'));
  expect(pageKey('https://example.com/a?id=1')).not.toBe(pageKey('https://example.com/a?id=12'));
});
it('同一份描述：改过几行还算；换了岗位不算', () => {
  expect(sameJd(LONG.join('\n'), [...LONG.slice(0, 4), '熟悉 Python，做过语音方向的课程项目', '加分项：写过测试'].join('\n'))).toBe(true);
  // 同一家公司的两个岗位，通用的要求一字不差
  expect(sameJd(LONG.join('\n'), [LONG[0], '负责馆藏检索服务的上线', ...LONG.slice(2)].join('\n'))).toBe(false);
  expect(sameJd(LONG.join('\n'), '岗位职责\n负责渡轮班次的需求预测\n任职要求\n熟悉 SQL')).toBe(false);
  expect(sameJd('', 'x')).toBe(false);
});
it('这一页收过没有：网址不变、描述换了的不算；描述没取到时只看网址', () => {
  const saved = { ...job, jd: { ...job.jd, text: LONG.join('\n') } };
  expect(collectedOn([saved], { url: 'https://example.com/job?utm_source=x', jd: LONG.slice(1).join('\n') })).toBe(saved);
  expect(collectedOn([saved], { url: 'https://example.com/job', jd: '负责渡轮班次的需求预测\n熟悉 SQL' })).toBeUndefined();
  expect(collectedOn([saved], { url: 'https://example.com/job', jd: null })).toBe(saved);
  // 描述没取到、选中了一段：先找选中的是哪个
  const other = { ...saved, id: 'other', createdAt: '2027-01-01T00:00:00Z', jd: { ...saved.jd, text: '负责渡轮班次的需求预测\n熟悉 SQL' } };
  expect(collectedOn([saved, other], { url: 'https://example.com/job', jd: null })).toBe(other);
  expect(collectedOn([saved, other], { url: 'https://example.com/job', jd: null, picked: LONG[0]! })).toBe(saved);
  // 描述没取到、两个岗位是同一个网址：从哪个岗位打开的标签页，就算哪个
  expect(collectedOn([saved, other], { url: 'https://example.com/job', jd: null, opened: id => id === 'old' })).toBe(saved);
  expect(collectedOn([saved, other], { url: 'https://example.com/job', jd: other.jd.text, opened: id => id === 'old' })).toBe(other);
  // 用户把取错的整段换掉了：网页上读到的还是原来那份，也算收过
  const fixed = { ...other, jdRead: LONG.join('\n') };
  expect(collectedOn([fixed], { url: 'https://example.com/job', jd: LONG.join('\n') })).toBe(fixed);
  expect(collectedOn([saved], { url: 'https://example.com/other', jd: LONG.join('\n') })).toBeUndefined();
});
