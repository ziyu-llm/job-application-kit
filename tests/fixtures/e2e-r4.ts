// 第 4 轮端到端实测用的资料：虚构简历（algo，补了实习和项目标题）+ 虚构岗位（青禾智能，从 v0.1 起就是编的）+ 虚构面经。
// 从 tests/acceptance/e2e-r4-live.test.ts 挪出来（v0.2 任务单 04），考题 1 的记分脚本（round4-replay-live）也要用同一份资料重过检查。
import { type Lang, type Profile, type ProfileField, type Source, sourceId } from '../../src/contracts';
import { interviewNotes } from './interview-notes';
import { algo } from './personas/algo';

const field = (lang: Lang, section: ProfileField['section'], index: number, key: string, value: string): ProfileField =>
  ({ id: `${lang}.${section}.${index}.${key}`, section, index, key, value, lang, quote: value });
// algo 这份虚构简历原来只拆了几个基本字段，这里补上实习和项目的标题，追问链才有项目可挂
export const profile: Profile = {
  ...algo,
  fields: [
    ...algo.fields,
    field('zh', 'experience', 0, 'company', '星图科技'), field('zh', 'experience', 0, 'title', 'NLP 算法实习生'),
    field('zh', 'project', 0, 'name', '基于 RAG 的课程问答助手'), field('zh', 'project', 1, 'name', 'LoRA 微调法律文本摘要模型'),
    field('en', 'experience', 0, 'company', 'Xingtu Technology'), field('en', 'experience', 0, 'title', 'NLP Algorithm Intern'),
    field('en', 'project', 0, 'name', 'RAG-based Course Q&A Assistant'), field('en', 'project', 1, 'name', 'LoRA Fine-tuning for Legal Summarization'),
  ],
};

export const jdZh: Source = {
  id: sourceId.jd('e2e-zh'), kind: 'jd', lang: 'zh',
  text: `青禾智能（虚构公司） NLP 算法工程师（校招）
岗位职责
1. 负责智能客服场景的意图识别、对话理解模型的训练、评测和迭代
2. 建设训练数据和评测集，负责数据清洗、标注规范和质量监控
3. 探索大模型微调（LoRA 等）和检索增强生成在客服场景的落地
任职要求
1. 计算机相关专业硕士及以上，熟悉 PyTorch 和 Transformer 结构
2. 有 NLP 项目或实习经验，了解 BERT、大模型微调
3. 有 Spark 等大规模数据处理经验者优先
4. 有线上模型部署和服务化经验者优先`,
};
export const jdEn: Source = {
  id: sourceId.jd('e2e-en'), kind: 'jd', lang: 'en',
  text: `Qinghe AI (fictional company) - Machine Learning Engineer, NLP (New Grad)
Responsibilities
- Train, evaluate and iterate intent classification and dialogue understanding models for customer-service products
- Build training and evaluation datasets, including data cleaning and quality monitoring
- Explore LLM fine-tuning (e.g. LoRA) and retrieval-augmented generation for production use cases
Qualifications
- M.S. in Computer Science or a related field; strong PyTorch skills and understanding of Transformer models
- Hands-on NLP project or internship experience
- Experience with large-scale data processing (Spark) is a plus
- Experience deploying models to production is a plus`,
};
const note = (jobId: string, n: number, source: Source): Source => ({ ...source, id: sourceId.interviewNote(jobId, `n${n}`) });

export const RUNS: Record<string, { lang: Lang; jd: Source; notes: Source[]; gaps: string[] }> = {
  zh: {
    lang: 'zh', jd: jdZh,
    notes: [note('e2e-zh', 1, interviewNotes[0]!), note('e2e-zh', 2, interviewNotes[1]!)],
    gaps: ['没有 Spark 等大规模数据处理经验', '没有线上模型部署和服务化经验'],
  },
  en: { lang: 'en', jd: jdEn, notes: [], gaps: ['没有 Spark 大规模数据处理经验', '没有把模型部署到生产环境的经验'] },
};
