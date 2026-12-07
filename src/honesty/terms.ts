// 技术词识别：词表（中英别名算同一个词）+ 英文专有名词的形状识别。
// 用来判断「凭空出现的新技能 / 工具」和「从 JD 照搬的关键词」。

interface TermGroup {
  name: string;
  aliases: string[];
  /** 大小写敏感（例如 Go，避免把英文动词 go 当成语言） */
  caseSensitive?: boolean;
}

const g = (name: string, ...aliases: string[]): TermGroup => ({ name, aliases: [name, ...aliases] });

export const TERM_GROUPS: TermGroup[] = [
  // 编程语言
  g('Python'), g('Java'), g('C++', 'cpp'), g('C#'), g('Golang'), { name: 'Go', aliases: ['Go'], caseSensitive: true },
  g('Rust'), g('Scala'), g('Kotlin'), g('Swift'), g('JavaScript'), g('TypeScript'), g('SQL'), g('Shell', 'Bash'),
  // 机器学习框架和工具
  g('PyTorch'), g('TensorFlow'), g('JAX'), g('Keras'), g('scikit-learn', 'sklearn'), g('XGBoost'), g('LightGBM'),
  g('Hugging Face', 'HuggingFace'), g('DeepSpeed'), g('Megatron'), g('vLLM'), g('TensorRT'), g('ONNX'), g('Triton'),
  g('CUDA'), g('FAISS'), g('Milvus'), g('LangChain'), g('LlamaIndex'), g('MLflow'), g('pandas'), g('NumPy'),
  // 数据和基础设施
  g('Spark'), g('Hive'), g('Hadoop'), g('Flink'), g('Kafka'), g('Airflow'), g('Tableau'), g('Power BI'),
  g('Docker'), g('Kubernetes', 'K8s'), g('Redis'), g('MySQL'), g('PostgreSQL', 'Postgres'), g('MongoDB'),
  g('Elasticsearch'), g('Nginx'), g('Linux'), g('Git'), g('AWS'), g('GCP'), g('Azure'), g('gRPC'), g('GraphQL'),
  g('React'), g('Vue'), g('Node.js', 'NodeJS'), g('Next.js'), g('Django'), g('Flask'), g('FastAPI'), g('Spring'),
  // 方法和方向（中英别名）
  g('强化学习', 'reinforcement learning', 'RLHF', 'PPO', 'DPO'),
  g('知识蒸馏', 'distillation', '蒸馏'),
  g('分布式训练', 'distributed training'),
  g('多模态', 'multimodal', 'multi-modal'),
  g('推荐系统', 'recommender system', 'recommendation system'),
  g('计算机视觉', 'computer vision'),
  g('目标检测', 'object detection'),
  g('语音识别', 'speech recognition', 'ASR'),
  g('模型量化', 'quantization', '量化'),
  g('剪枝', 'pruning'),
  g('微调', 'fine-tune', 'fine-tuned', 'fine-tuning', 'finetune', 'finetuning'),
  g('预训练', 'pre-training', 'pretraining', 'pre-trained', 'pretrained'),
  g('RAG', '检索增强', 'retrieval-augmented'),
  g('LoRA'),
  g('智能体', 'agent', 'agents'),
  g('提示词工程', 'prompt engineering'),
  g('A/B 测试', 'A/B test', 'A/B testing', 'A/B 实验', 'AB test'),
  g('因果推断', 'causal inference'),
  g('时间序列', 'time series'),
  g('特征工程', 'feature engineering'),
  g('向量数据库', 'vector database'),
  g('知识图谱', 'knowledge graph'),
  g('图神经网络', 'graph neural network', 'GNN'),
  g('Transformer'),
  g('BERT'),
  g('大模型', 'LLM', 'large language model'),
  g('自然语言处理', 'NLP', 'natural language processing'),
];

/** 形状像专有名词、但不是技能的英文词 */
const SHAPE_STOPLIST = new Set(['ai', 'i', 'ok', 'id', 'hr', 'phd', 'ms', 'bs', 'ceo', 'cto', 'pm', 'q&a', 'qa', 'api', 'apis', 'gpa', 'auc', 'ui', 'ux', 'it', 'kpi', 'okr', 'b.eng', 'm.s', 'b.s']);

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function aliasRe(alias: string, caseSensitive: boolean) {
  const flags = caseSensitive ? 'g' : 'gi';
  // 含中文的别名直接子串匹配；英文别名两边不能紧挨字母数字
  if (/[一-鿿]/.test(alias)) return new RegExp(escapeRe(alias).replace(/ /g, '\\s*'), flags);
  return new RegExp(`(?<![A-Za-z0-9])${escapeRe(alias).replace(/ /g, '\\s*')}(?![A-Za-z0-9+#])`, flags);
}

/** 文本里命中的那个别名（原样返回句子里的写法）；没命中返回 null */
function groupMatch(group: TermGroup, text: string): string | null {
  const t = text.normalize('NFKC');
  for (const a of group.aliases) {
    const m = t.match(aliasRe(a, !!group.caseSensitive));
    if (m) return m[0];
  }
  return null;
}

function groupIn(group: TermGroup, text: string): boolean {
  return groupMatch(group, text) !== null;
}

/** 英文里形状像技术名词的词：全大写缩写、驼峰、带数字或 + #（如 RAG、PyTorch、Qwen-7B、C++） */
export function shapeTerms(text: string): string[] {
  const t = text.normalize('NFKC');
  const tokens = t.match(/[A-Za-z][A-Za-z0-9]*(?:[-.+#][A-Za-z0-9+#]*)*/g) ?? [];
  return tokens.filter((tok) => {
    if (SHAPE_STOPLIST.has(tok.toLowerCase())) return false;
    const allCaps = /^[A-Z][A-Z0-9]+$/.test(tok);
    const camel = /[a-z][A-Z]/.test(tok);
    const special = /[0-9+#]/.test(tok) && /[A-Za-z]{2,}|[A-Z]/.test(tok);
    return allCaps || camel || special;
  });
}

export interface TermHit {
  term: string;
  /** 在 JD 里出现过 → 判为「照搬 JD 关键词」，否则判为「新事实」 */
  inJd: boolean;
}

/**
 * 句子里的技术词，如果在用户资料里找不到，就返回出来。
 * @param userMaterial 用户本人资料的全部原文（简历、字段、想法、深度履历，中英都算）
 * @param jdText 岗位描述原文（可以为空）
 */
export function missingTerms(sentence: string, userMaterial: string, jdText: string): TermHit[] {
  const out: TermHit[] = [];
  const seen = new Set<string>();
  const material = userMaterial.normalize('NFKC');
  for (const group of TERM_GROUPS) {
    const matched = groupMatch(group, sentence);
    if (!matched) continue;
    seen.add(group.name.toLowerCase());
    for (const a of group.aliases) seen.add(a.toLowerCase());
    if (!groupIn(group, material)) out.push({ term: matched, inJd: groupIn(group, jdText) });
  }
  const lowerMaterial = material.toLowerCase();
  for (const tok of shapeTerms(sentence)) {
    if (seen.has(tok.toLowerCase())) continue;
    seen.add(tok.toLowerCase());
    if (!lowerMaterial.includes(tok.toLowerCase())) {
      out.push({ term: tok, inJd: jdText.toLowerCase().includes(tok.toLowerCase()) });
    }
  }
  return out;
}
