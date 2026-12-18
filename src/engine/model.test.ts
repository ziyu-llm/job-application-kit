import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EFFORT, MODEL } from '../config/model';
import { fieldExtractionSchema } from '../contracts';
import { createClaudeModel, structuredOutput, type ModelRequest } from './model';
import Anthropic from '@anthropic-ai/sdk';

const sdk = vi.hoisted(() => ({ construct: vi.fn(), create: vi.fn() }));
vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@anthropic-ai/sdk')>();
  return {
    ...actual,
    default: class {
      static AuthenticationError = actual.AuthenticationError;
      static PermissionDeniedError = actual.PermissionDeniedError;
      static RateLimitError = actual.RateLimitError;
      static APIConnectionError = actual.APIConnectionError;
      static APIError = actual.APIError;
      constructor(options: unknown) { sdk.construct(options); }
      messages = { stream: (payload: unknown, options: unknown) => ({ finalMessage: () => sdk.create(payload, options) }) };
    },
  };
});
const request: ModelRequest = { system: '整理资料', prompt: '{}', schema: fieldExtractionSchema };
beforeEach(() => vi.clearAllMocks());

describe('Claude 调用层：SDK 完全模拟，不发送网络请求', () => {
  it('浏览器配置、模型、effort、adaptive thinking 和 structured outputs', async () => {
    sdk.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"fields":[]}' }] });
    const call = createClaudeModel({ apiKey: 'test-only-placeholder' });
    expect(sdk.construct).not.toHaveBeenCalled();
    expect(await structuredOutput(call, request)).toEqual({ fields: [] });
    expect(sdk.construct).toHaveBeenCalledWith({ apiKey: 'test-only-placeholder', dangerouslyAllowBrowser: true });
    const payload = sdk.create.mock.calls[0]![0];
    expect(payload).toMatchObject({
      model: MODEL, thinking: { type: 'adaptive' },
      output_config: { effort: EFFORT, format: { type: 'json_schema', schema: fieldExtractionSchema } },
      system: request.system, messages: [{ role: 'user', content: request.prompt }],
    });
    expect(payload).not.toHaveProperty('temperature');
    expect(payload).not.toHaveProperty('citations');
    await call(request);
    expect(sdk.construct).toHaveBeenCalledOnce();
  });

  it('带图片的请求：图片放在文字前面，一起给模型', async () => {
    sdk.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }] });
    await createClaudeModel({ apiKey: 'test-only-placeholder' })({ ...request, images: [{ mediaType: 'image/jpeg', data: 'AAAA' }] });
    expect(sdk.create.mock.calls.at(-1)![0].messages).toEqual([{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }, { type: 'text', text: request.prompt },
    ] }]);
  });
  it('缺 key 时不创建 SDK client', async () => {
    await expect(createClaudeModel({ apiKey: ' ' })(request)).rejects.toThrow('填写 Claude API key');
    expect(sdk.construct).not.toHaveBeenCalled();
  });

  it('未知错误不泄漏原始错误', async () => {
    sdk.create.mockRejectedValue(new Error('sensitive request details'));
    await expect(createClaudeModel({ apiKey: 'test-only-placeholder' })(request))
      .rejects.toThrow('Claude 调用失败，请检查 API key、网络和额度后重试');
  });

  it('收到一半断住：15 分钟后取消请求并说清楚，不会一直等', async () => {
    vi.useFakeTimers();
    try {
      let signal!: AbortSignal;
      sdk.create.mockImplementation((_payload: unknown, options: { signal: AbortSignal }) => new Promise((_, reject) => {
        signal = options.signal; signal.addEventListener('abort', () => reject(new Error('aborted')));
      }));
      const failed = expect(createClaudeModel({ apiKey: 'test-only-placeholder' })(request)).rejects.toThrow('超过 15 分钟没有写完');
      await vi.advanceTimersByTimeAsync(15 * 60_000 - 1);
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await failed;
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it.each([
    [new Anthropic.AuthenticationError(401, {}, 'sensitive request details', new Headers()), 'Claude API key 不正确，请在主页面检查或重新填写'],
    [new Anthropic.PermissionDeniedError(403, {}, 'sensitive request details', new Headers()), '没有调用 Claude 的权限，或所在地区不支持，请检查账户权限和地区限制'],
    [new Anthropic.RateLimitError(429, {}, 'sensitive request details', new Headers()), 'Claude 请求太频繁或额度不够，请稍后重试并检查账户额度'],
    [new Anthropic.APIConnectionError({ message: 'sensitive request details' }), '无法连接 Claude，请检查网络；中国大陆需要配置代理'],
    [new Anthropic.APIError(500, {}, 'sensitive request details', new Headers()), 'Claude API 请求失败（状态码：500），请稍后重试'],
    [new Anthropic.APIError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low. sensitive request details' } }, undefined, new Headers()), 'Claude 账户余额不足，请充值后重试'],
    [new Anthropic.APIError(402, {}, 'sensitive request details', new Headers()), 'Claude 账户余额不足，请充值后重试'],
    [new Anthropic.APIError(400, {}, 'sensitive request details', new Headers()), 'Claude API 请求失败（状态码：400），请稍后重试'],
  ])('SDK %s 分类提示且不暴露原始信息', async (error, expected) => {
    sdk.create.mockRejectedValue(error);
    const caught = await createClaudeModel({ apiKey: 'test-only-placeholder' })(request).catch((failure: unknown) => failure);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe(expected);
    expect((caught as Error).message).not.toContain('sensitive request details');
  });

  it.each([
    ['refusal', '拒绝了这次请求'],
    ['max_tokens', '结果不完整'],
    ['pause_turn', '未完整完成'],
    ['model_context_window_exceeded', '未完整完成'],
  ])('%s 即使包含合法 JSON 也不能继续使用', async (stop_reason, error) => {
    await expect(structuredOutput(async () => ({
      stop_reason, content: [{ type: 'text', text: '{"fields":[]}' }],
    }), request)).rejects.toThrow(error);
  });

  it('忽略 thinking block，仅解析文本块', async () => {
    expect(await structuredOutput(async () => ({
      stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: '{"fields":[]}' }],
    }), request)).toEqual({ fields: [] });
  });

  it.each(['', '{invalid', '```json\n{}\n```'])('无效 JSON 返回可读错误：%s', async (text) => {
    await expect(structuredOutput(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] }), request))
      .rejects.toThrow('内容格式不正确');
  });
});
