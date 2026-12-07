// 第 2 轮收尾（界面重做，2026-11-21 产品负责人定）：投递链接和进度、开放题的字数限制从网申框来。
import { describe, expect, it } from 'vitest';
import {
  type CompanyPack,
  type OpenAnswer,
  answerLimit,
  applyStepsDone,
  applyUrlOf,
  countByUnit,
  currentPackStep,
  isApplyPageUrl,
  isHttpUrl,
  limitFromField,
  limitOverBy,
  parseLimitText,
  progressOf,
} from '../../src/contracts';

function pack(over: Partial<CompanyPack> = {}): CompanyPack {
  return {
    id: 'p1', company: '阿里巴巴', role: 'AI数据工程师', lang: 'zh',
    jd: { id: 'jd:p1', kind: 'jd', lang: 'zh', text: '岗位描述', url: 'https://talent.example.com/job/123' },
    interviewNotes: [], stage: 'collected', createdAt: '', findings: [], confirmedFindings: [],
    ...over,
  };
}

describe('投递链接', () => {
  it('没粘贴过就用收岗位时的网址；粘贴过以粘贴的为准', () => {
    expect(applyUrlOf(pack())).toBe('https://talent.example.com/job/123');
    expect(applyUrlOf(pack({ applyUrl: 'https://apply.example.com/form?id=9' }))).toBe('https://apply.example.com/form?id=9');
    expect(applyUrlOf(pack({ jd: { id: 'jd:p1', kind: 'jd', lang: 'zh', text: 'x' } }))).toBeNull();
  });

  it('只收 http / https 网址', () => {
    expect(isHttpUrl('https://a.com/x')).toBe(true);
    expect(isHttpUrl('http://a.com')).toBe(true);
    expect(isHttpUrl('  https://a.com/x  ')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('a.com/x')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
  });

  it('网址开头和投递链接一样就算投递页；# 后面不算；不能把 id=12 认成 id=123', () => {
    const p = pack({ applyUrl: 'https://apply.example.com/form/' });
    expect(isApplyPageUrl('https://apply.example.com/form', p)).toBe(true);
    expect(isApplyPageUrl('https://apply.example.com/form/step2?x=1', p)).toBe(true);
    expect(isApplyPageUrl('https://apply.example.com/form#top', p)).toBe(true);
    expect(isApplyPageUrl('https://apply.example.com/formula', p)).toBe(false);
    expect(isApplyPageUrl('https://other.example.com/form', p)).toBe(false);

    const q = pack({ applyUrl: 'https://a.com/apply?id=12' });
    expect(isApplyPageUrl('https://a.com/apply?id=12&step=2', q)).toBe(true);
    expect(isApplyPageUrl('https://a.com/apply?id=123', q)).toBe(false);

    expect(isApplyPageUrl('https://a.com/x', pack({ jd: { id: 'j', kind: 'jd', lang: 'zh', text: 'x' } }))).toBe(false);
  });
});

describe('投递进度', () => {
  it('旧公司包没有 progress，当成什么都没做', () => {
    expect(progressOf(pack())).toEqual({ resume: 'todo' });
    expect(applyStepsDone(pack())).toBe(0);
  });

  it('改简历做完或跳过都算一步；打开过投递页、点过填完了各算一步', () => {
    expect(applyStepsDone(pack({ progress: { resume: 'skipped' } }))).toBe(1);
    expect(applyStepsDone(pack({ progress: { resume: 'done', applyOpenedAt: 't' } }))).toBe(2);
    expect(applyStepsDone(pack({ progress: { resume: 'done', applyOpenedAt: 't', formDoneAt: 't' } }))).toBe(3);
  });

  it('打开公司包时停在哪一步：没点我要投 → 匹配；之后停在第一件没做的事', () => {
    expect(currentPackStep(pack())).toBe('match');
    expect(currentPackStep(pack({ stage: 'applying' }))).toBe('tailor');
    expect(currentPackStep(pack({ stage: 'applying', progress: { resume: 'skipped' } }))).toBe('go');
    expect(currentPackStep(pack({ stage: 'applying', progress: { resume: 'done', applyOpenedAt: 't' } }))).toBe('fill');
    expect(currentPackStep(pack({ stage: 'applying', progress: { resume: 'done', applyOpenedAt: 't', formDoneAt: 't' } }))).toBe('fill');
  });
});

describe('开放题的字数限制', () => {
  it('题目里写的字数：中文几种常见写法', () => {
    expect(parseLimitText('自我评价（200 字以内）')).toEqual({ max: 200, unit: 'chars' });
    expect(parseLimitText('请简述你的项目经历，不超过500字')).toEqual({ max: 500, unit: 'chars' });
    expect(parseLimitText('为什么选择我们？(300字)')).toEqual({ max: 300, unit: 'chars' });
    expect(parseLimitText('职业规划，限 150 字')).toEqual({ max: 150, unit: 'chars' });
    expect(parseLimitText('自我介绍，字数300-500字')).toEqual({ max: 500, unit: 'chars' });
    expect(parseLimitText('最多 1,000 个字')).toEqual({ max: 1000, unit: 'chars' });
  });

  it('题目里写的字数：英文按单词或字符', () => {
    expect(parseLimitText('Why do you want to join? (max 300 words)')).toEqual({ max: 300, unit: 'words' });
    expect(parseLimitText('Tell us about yourself in no more than 250 words.')).toEqual({ max: 250, unit: 'words' });
    expect(parseLimitText('Cover letter (1,500 characters maximum)')).toEqual({ max: 1500, unit: 'chars' });
    expect(parseLimitText('Describe a project. 200-400 words')).toEqual({ max: 400, unit: 'words' });
    expect(parseLimitText('Up to 800 characters')).toEqual({ max: 800, unit: 'chars' });
  });

  it('没写限制、或者数字不是字数，就不限', () => {
    expect(parseLimitText('自我评价')).toBeNull();
    expect(parseLimitText('2025 年你做过最有挑战的项目')).toBeNull();
    expect(parseLimitText('500字左右')).toBeNull();
    expect(parseLimitText('Tell us about yourself')).toBeNull();
    expect(parseLimitText('')).toBeNull();
  });

  it('网申框自己的 maxlength 优先；没有就看框的标题，再看框里的灰字', () => {
    expect(limitFromField({ maxLength: 200, label: '不超过 500 字', placeholder: '' })).toEqual({ max: 200, unit: 'chars' });
    expect(limitFromField({ maxLength: null, label: '自我评价（300字以内）', placeholder: '' })).toEqual({ max: 300, unit: 'chars' });
    expect(limitFromField({ maxLength: null, label: 'Why us?', placeholder: 'Max 200 words' })).toEqual({ max: 200, unit: 'words' });
    expect(limitFromField({ maxLength: null, label: '自我评价', placeholder: '' })).toBeNull();
  });

  it('按单位数：中文按字符，英文 words 按空格分开的单词', () => {
    expect(countByUnit('我是陈可', 'chars')).toBe(4);
    expect(countByUnit('I am  Ke Chen.\nHello', 'words')).toBe(5);
    expect(countByUnit('   ', 'words')).toBe(0);
  });

  it('超了几个；不限或没超时是 0', () => {
    expect(limitOverBy('一二三四五', { max: 3, unit: 'chars' })).toBe(2);
    expect(limitOverBy('一二三', { max: 3, unit: 'chars' })).toBe(0);
    expect(limitOverBy('a b c d', { max: 2, unit: 'words' })).toBe(2);
    expect(limitOverBy('随便多长', null)).toBe(0);
  });

  it('旧回答只有 maxChars，也能读出限制', () => {
    const base: OpenAnswer = { id: 'a', question: 'q', lang: 'zh', sentences: [], createdAt: '' };
    expect(answerLimit({ ...base, limit: { max: 300, unit: 'words' } })).toEqual({ max: 300, unit: 'words' });
    expect(answerLimit({ ...base, maxChars: 200 })).toEqual({ max: 200, unit: 'chars' });
    expect(answerLimit({ ...base, maxChars: null })).toBeNull();
    expect(answerLimit(base)).toBeNull();
  });
});
