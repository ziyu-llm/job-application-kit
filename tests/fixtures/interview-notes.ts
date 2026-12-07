// 虚构面经。公司名是虚构的，不对应任何真实面试。
import type { Source } from '../../src/contracts';

export const interviewNotes: Source[] = [
  {
    id: 'interview:demo-nlp:n1',
    kind: 'interview_note',
    lang: 'zh',
    url: 'https://example.com/interview/nlp-1',
    text: `某大模型公司 NLP 算法岗 校招一面（约 60 分钟）
1. 自我介绍，然后挑一段实习深挖：数据是怎么清洗的？去重用的什么方法？阈值怎么定的？
2. BERT 和 GPT 在预训练目标上有什么区别？
3. 讲一下 LoRA 的原理，为什么能减少显存？秩 r 一般怎么选？
4. RAG 系统里检索效果不好时，你会从哪几个方向排查？
5. 手撕代码：实现一个带温度的 softmax。
6. 反问环节：问了团队现在主要做什么方向。`,
  },
  {
    id: 'interview:demo-backend:n1',
    kind: 'interview_note',
    lang: 'zh',
    url: 'https://example.com/interview/backend-1',
    text: `某 AI 应用公司 后端开发（大模型平台方向）二面
1. 项目里 Redis 缓存是怎么设计的？缓存和数据库不一致怎么处理？
2. 接口响应时间优化，你具体量过哪些指标？
3. 大模型调用失败或超时，你的重试策略是什么？
4. 场景题：设计一个提示词模板的版本管理系统。
5. Go 的 goroutine 和线程有什么区别？`,
  },
  {
    id: 'interview:demo-ds:n1',
    kind: 'interview_note',
    lang: 'en',
    url: 'https://example.com/interview/ds-1',
    text: `Data Scientist (new grad) phone screen at a fictional e-commerce company
1. Walk me through an A/B test you designed. How did you choose the sample size?
2. What would you do if the treatment group shows a significant lift but the sample ratio is off?
3. SQL: compute 7-day retention by signup cohort.
4. How do you explain AUC to a non-technical stakeholder?`,
  },
];
