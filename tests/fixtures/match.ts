import type { MatchSummary } from '../../src/contracts';

export function matchFixture(overrides: Partial<MatchSummary> = {}): MatchSummary {
  return {
    version: 2, jdSourceId: 'jd:fixture', lang: 'zh', resumeLang: 'zh', createdAt: '2026-11-20T00:00:00Z',
    dimensions: [{ dimension: 'skills', score: 80 }, { dimension: 'experience', score: 70 }, { dimension: 'education', score: 90 }, { dimension: 'domain', score: 60 }],
    overview: '已有后端开发和大模型应用项目经历。岗位方向较接近，可以尝试申请。',
    strengths: ['做过 TypeScript 和 React 项目。'], gaps: ['需要补充岗位要求的行业经验。'], advice: '建议投递，重点介绍相关项目。',
    langRequirement: null,
    ...overrides,
  };
}
