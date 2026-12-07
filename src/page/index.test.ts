// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectPageLang, getSelectionText } from './index';

function page(lang: string | null, text: string): Document {
  const doc = document.implementation.createHTMLDocument();
  if (lang !== null) doc.documentElement.lang = lang;
  doc.body.textContent = text;
  return doc;
}

describe('detectPageLang', () => {
  it('recognizes an English careers page containing a little Chinese', () => {
    expect(detectPageLang(page('en-US', 'Join our engineering team. Build reliable software and services. 中文')))
      .toEqual({ lang: 'en', confidence: 'low' });
  });

  it('recognizes Chinese text mixed with many English technology names', () => {
    expect(detectPageLang(page('zh-CN', '岗位职责：开发与维护数据服务，参与系统设计和性能优化。要求熟悉 Python TypeScript React SQL Docker Kubernetes。')))
      .toEqual({ lang: 'zh', confidence: 'high' });
  });

  it.each([
    ['zh', '欢迎加入我们的团队，参与开发和维护招聘系统。'],
    ['en', 'Welcome to our team. We build reliable software.'],
  ] as const)('uses body text without a lang attribute (%s)', (lang, text) => {
    expect(detectPageLang(page(null, text))).toEqual({ lang, confidence: lang === 'zh' ? 'high' : 'low' });
  });

  it.each([
    ['en-US', '欢迎加入我们的团队，参与开发和维护招聘系统。', 'zh'],
    ['zh-CN', 'Welcome to our team. We build reliable software.', 'en'],
  ] as const)('prefers the body when %s conflicts', (declared, text, lang) => {
    expect(detectPageLang(page(declared, text))).toEqual({ lang, confidence: lang === 'zh' ? 'high' : 'low' });
  });

  it('counts long English technology names as words rather than letters', () => {
    expect(detectPageLang(page('zh-CN', '熟悉 PyTorch、TensorFlow、Kubernetes、LangChain 和 HuggingFace Transformers')))
      .toEqual({ lang: 'zh', confidence: 'low' });
  });

  it('accepts mixed-case language tags with regions', () => {
    expect(detectPageLang(page(' ZH-TW ', '歡迎加入我們的團隊，開發可靠的軟體。')))
      .toEqual({ lang: 'zh', confidence: 'low' });
  });

  it('uses body text when the declared language is unsupported', () => {
    expect(detectPageLang(page('fr', 'Welcome to our engineering team.')))
      .toEqual({ lang: 'en', confidence: 'low' });
  });

  it('falls back to the declared language for a body without letters', () => {
    expect(detectPageLang(page('zh-CN', '12345 !!!'))).toEqual({ lang: 'zh', confidence: 'low' });
  });

  it('defaults to English with low confidence when neither signal exists', () => {
    expect(detectPageLang(page(null, ''))).toEqual({ lang: 'en', confidence: 'low' });
  });

  it.each(['en', null])('trusts substantial Chinese body text over html lang=%s', (lang) => {
    expect(detectPageLang(page(lang, '岗位职责：负责游戏质量评测，分析玩家反馈并编写测试报告。'.repeat(5))))
      .toEqual({ lang: 'zh', confidence: 'high' });
  });

  it('trusts substantial English body text over a Chinese html tag', () => {
    expect(detectPageLang(page('zh', 'We build reliable systems and work together to improve product quality. '.repeat(5))))
      .toEqual({ lang: 'en', confidence: 'high' });
  });

  it('keeps very short text low-confidence even when html agrees', () => {
    expect(detectPageLang(page('zh', '招聘测试工程师'))).toEqual({ lang: 'zh', confidence: 'low' });
  });

  it.each([3, 4, 6])('keeps a substantial mixed sample near the threshold low (%i Han units)', (count) => {
    const text = '中'.repeat(count) + ' word'.repeat(20 - count);
    expect(detectPageLang(page(count >= 4 ? 'zh' : 'en', text)))
      .toEqual({ lang: count >= 4 ? 'zh' : 'en', confidence: 'low' });
  });

  it('samples only the beginning of the body', () => {
    expect(detectPageLang(page('en', 'English '.repeat(600) + '中文招聘要求'.repeat(1000))))
      .toEqual({ lang: 'en', confidence: 'high' });
  });

  it('ignores script and style text without changing the document', () => {
    const doc = page('zh', '我们招聘工程师，欢迎加入团队。');
    for (const tag of ['script', 'style', 'noscript', 'template']) {
      const node = doc.createElement(tag);
      node.textContent = 'English code and styles '.repeat(100);
      doc.body.append(node);
    }
    const original = doc.documentElement.outerHTML;
    expect(detectPageLang(doc)).toEqual({ lang: 'zh', confidence: 'low' });
    expect(doc.documentElement.outerHTML).toBe(original);
  });
});

describe('getSelectionText', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.getSelection()?.removeAllRanges();
    document.body.replaceChildren();
  });

  it('reads an actual selection, keeping newlines and collapsing spaces', () => {
    const element = document.createElement('pre');
    element.textContent = '  岗位   描述\nPython\t  SQL\n\n申请方式  ';
    document.body.append(element);
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()!.addRange(range);
    expect(getSelectionText(window)).toBe('岗位 描述\nPython SQL\n\n申请方式');
  });

  it('returns an empty string when nothing is selected', () => {
    expect(getSelectionText(window)).toBe('');
  });

  it('returns an empty string when the selection API returns null', () => {
    vi.spyOn(window, 'getSelection').mockReturnValue(null);
    expect(getSelectionText(window)).toBe('');
  });

  it('normalizes Windows line endings and nonbreaking spaces', () => {
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => '  First\u00a0\u00a0line\r\nSecond\rThird  ',
    } as Selection);
    expect(getSelectionText(window)).toBe('First line\nSecond\nThird');
  });
});
