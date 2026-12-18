import Anthropic from '@anthropic-ai/sdk';
import { EFFORT, MODEL } from '../config/model';
import type { EngineOptions, JsonSchema } from '../contracts';

/** 给模型看的一页图片：base64，不带 data: 前缀 */
export interface PageImage { mediaType: 'image/jpeg' | 'image/png'; data: string }

export interface ModelRequest {
  system: string;
  prompt: string;
  schema: JsonSchema;
  /** 放在文字前面一起给模型看的图片（对照页面整理简历，任务单 22） */
  images?: PageImage[];
}

/** Small transport seam: tests return response blocks without creating an SDK client. */
export interface ModelResponse {
  stop_reason: string | null;
  content: { type: string; text?: string }[];
}
export type ModelCall = (request: ModelRequest) => Promise<ModelResponse>;

/**
 * 单次输出上限（思考也算在里面）。2026-12-13 从 16000 调到 32000：3 道面试题一批实测写到 15286，再长整份题库就会失败。
 * 上限这么高时 SDK 要求用流式（stream）接收，否则直接报错；收完整条再往下走，用起来和以前一样。
 */
const MAX_TOKENS = 32000;
/**
 * 一次调用最多等这么久。SDK 自己的超时只管到「开始收」为止，收到一半断住会一直等，页面就一直显示「正在生成」。
 * 写满 32000 大约要 10 分钟，所以留 15 分钟。
 */
const TIMEOUT_MS = 15 * 60_000;

export function createClaudeModel(options: EngineOptions): ModelCall {
  let client: Anthropic | undefined;
  return async (request) => {
    if (!options.apiKey.trim()) throw new Error('请先在主页面填写 Claude API key');
    client ??= new Anthropic({ apiKey: options.apiKey, dangerouslyAllowBrowser: true });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await client.messages.stream({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: EFFORT,
          format: { type: 'json_schema', schema: { ...request.schema } },
        },
        system: request.system,
        messages: [{
          role: 'user',
          content: request.images?.length
            ? [...request.images.map((image) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: image.mediaType, data: image.data } })), { type: 'text' as const, text: request.prompt }]
            : request.prompt,
        }],
      }, { signal: controller.signal }).finalMessage();
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Claude 超过 15 分钟没有写完，已停止。请检查网络后重试');
      // Do not surface SDK request details: these can contain the key or resume.
      if (error instanceof Anthropic.AuthenticationError) {
        throw new Error('Claude API key 不正确，请在主页面检查或重新填写');
      }
      if (error instanceof Anthropic.PermissionDeniedError) {
        throw new Error('没有调用 Claude 的权限，或所在地区不支持，请检查账户权限和地区限制');
      }
      // 余额用完：接口给 billing_error，也会给 400 加一句英文说明
      if (error instanceof Anthropic.APIError && (error.type === 'billing_error' || error.status === 402 || /credit balance/i.test(error.message))) {
        throw new Error('Claude 账户余额不足，请充值后重试');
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
    } finally {
      clearTimeout(timer);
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
