// 假的 Claude：在测试用的 Chrome 里拦下插件后台发给 api.anthropic.com 的请求，回一份虚构的匹配度。不联网、不花钱
const MATCH = { company: '砚湖智能', role: '大模型算法工程师（自然语言方向）', dimensions: [['skills', 88], ['experience', 74], ['education', 90], ['domain', 80]].map(([dimension, score]) => ({ dimension, score })),
  overview: '虚构总评。', strengths: ['虚构优势。'], gaps: ['虚构差距。'], advice: '虚构建议。', langRequirement: null };
const stream = (text) => [
  ['message_start', { message: { id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
  ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }], ['content_block_delta', { index: 0, delta: { type: 'text_delta', text } }], ['content_block_stop', { index: 0 }],
  ['message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }], ['message_stop', {}],
].map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`).join('');

/** 返回 calls（被调用几次）、wait（过多久回话，毫秒）、offline（当成断网） */
export async function fakeClaude(chrome) {
  const claude = { calls: 0, wait: 300, offline: false };
  const worker = await chrome.worker();
  worker.on('Fetch.requestPaused', ({ requestId, request }) => {
    if (request.method === 'OPTIONS') return worker.send('Fetch.continueRequest', { requestId });
    claude.calls++;
    if (claude.offline) return worker.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' }).catch(() => {});
    setTimeout(() => worker.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/event-stream' }, { name: 'access-control-allow-origin', value: '*' }], body: Buffer.from(stream(JSON.stringify(MATCH))).toString('base64') }).catch(() => {}), claude.wait);
  });
  await worker.send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.anthropic.com/*' }] });
  return claude;
}
