import Anthropic from '@anthropic-ai/sdk';
import { EFFORT, MODEL } from '../config/model';
import type { EngineOptions, JsonSchema } from '../contracts';

export interface ModelRequest {
  system: string;
  prompt: string;
  schema: JsonSchema;
}

/** Small transport seam: tests return response blocks without creating an SDK client. */
export interface ModelResponse {
  stop_reason: string | null;
  content: { type: string; text?: string }[];
}
export type ModelCall = (request: ModelRequest) => Promise<ModelResponse>;

export function createClaudeModel(options: EngineOptions): ModelCall {
  let client: Anthropic | undefined;
  return async (request) => {
    if (!options.apiKey.trim()) throw new Error('请先在管理页填写 Claude API key');
    client ??= new Anthropic({ apiKey: options.apiKey, dangerouslyAllowBrowser: true });
    try {
      return await client.messages.create({
        model: MODEL,
        max_tokens: 16000,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: EFFORT,
          format: { type: 'json_schema', schema: { ...request.schema } },
        },
        system: request.system,
        messages: [{ role: 'user', content: request.prompt }],
      });
    } catch (error) {
      // Do not surface SDK request details: these can contain the key or resume.
      if (error instanceof Anthropic.AuthenticationError) {
        throw new Error('Claude API key 不正确，请在管理页检查或重新填写');
      }
      if (error instanceof Anthropic.PermissionDeniedError) {
        throw new Error('没有调用 Claude 的权限，或所在地区不支持，请检查账户权限和地区限制');
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new Error('Claude 请求太频繁或额度不够，请稍后重试并检查账户额度');
      }
      if (error instanceof Anthropic.APIConnectionError) {
        throw new Error('无法连接 Claude，请检查网络；中国大陆需要配置代理');
      }
      if (error instanceof Anthropic.APIError) {
        throw new Error(`Claude API 请求失败（状态码：${error.status ?? '未知'}），请稍后重试`);
      }
      throw new Error('Claude 调用失败，请检查 API key、网络和额度后重试');
    }
  };
}

export async function structuredOutput(
  model: ModelCall,
  request: ModelRequest,
  formatError = 'Claude 返回的内容格式不正确，请重试',
): Promise<unknown> {
  const response = await model(request);
  if (response.stop_reason === 'refusal') throw new Error('Claude 拒绝了这次请求，请检查输入内容后重试');
  if (response.stop_reason === 'max_tokens') throw new Error('生成内容超过长度限制，结果不完整，请缩短输入后重试');
  if (response.stop_reason !== 'end_turn') throw new Error('Claude 未完整完成这次生成，请重试');
  const text = response.content.filter((block) => block.type === 'text').map((block) => block.text ?? '').join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(formatError);
  }
}
