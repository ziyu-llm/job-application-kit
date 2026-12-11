import { expect, it } from 'vitest';
import type { Job } from '../contracts';
import { findDuplicateJob } from './jobs';

const job: Job = { id: 'old', company: '', role: '', lang: 'zh', jd: { id: 'jd:old', kind: 'jd', lang: 'zh', url: 'https://example.com/job', text: '熟悉 React 和 TypeScript' }, stage: 'collected', createdAt: '', interviewNotes: [], findings: [], confirmedFindings: [] };
it.each([
  { name: '同 URL 同文', url: job.jd.url, text: job.jd.text, duplicate: true },
  { name: '统一全半角空白', url: job.jd.url, text: '熟悉　Ｒｅａｃｔ\n和  TypeScript', duplicate: true },
  { name: '选中原文的一部分', url: job.jd.url, text: 'React 和 TypeScript', duplicate: true },
  { name: '新选区包含原文', url: job.jd.url, text: '岗位要求：熟悉 React 和 TypeScript，欢迎应届生', duplicate: true },
  { name: '同 URL 不同文', url: job.jd.url, text: '熟悉 Python 和数据分析', duplicate: false },
  { name: '不同 URL 同文', url: 'https://example.com/other', text: job.jd.text, duplicate: false },
  { name: '空白不查重', url: job.jd.url, text: ' \n ', duplicate: false },
])('$name', ({ url, text, duplicate }) => {
  expect(findDuplicateJob([job], { url, text })).toBe(duplicate ? job : undefined);
});
