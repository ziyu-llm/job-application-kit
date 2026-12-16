// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Window as HappyWindow } from 'happy-dom';
import { isExtensionMessage } from '../contracts';
import { handleMessage } from './messages';

function setupPage() {
  document.documentElement.lang = 'en-US';
  document.title = 'Software Engineer — Careers';
  document.body.textContent = 'Build reliable software.\nJoin   our team.';
}

describe('handleMessage', () => {
  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    document.body.replaceChildren();
    document.documentElement.removeAttribute('lang');
    document.title = '';
  });

  it('没有字、只写着加载中才算空壳；字少的普通网页不算', () => {
    const blank = (text: string) => { document.body.textContent = text; return (handleMessage({ type: 'GET_JOB_PAGE' }, document, window) as { blank: boolean }).blank; };
    expect(['', ' ', 'Loading...', '加载中…'].map(blank)).toEqual([true, true, true, true]);
    expect(['普通网页', 'Loading dock worker'].map(blank)).toEqual([false, false]);
  });

  it('captures selected text with page metadata and language', () => {
    setupPage();
    const range = document.createRange();
    range.selectNodeContents(document.body);
    window.getSelection()!.addRange(range);
    const response = handleMessage({ type: 'GET_SELECTION' }, document, window);
    expect(response).toEqual({
      type: 'SELECTION_CAPTURED',
      text: 'Build reliable software.\nJoin our team.',
      url: document.URL,
      pageTitle: 'Software Engineer — Careers',
      lang: { lang: 'en', confidence: 'low' },
    });
    expect(isExtensionMessage(response)).toBe(true);
  });

  it('captures an empty string when nothing is selected', () => {
    setupPage();
    expect(handleMessage({ type: 'GET_SELECTION' }, document, window)).toMatchObject({
      type: 'SELECTION_CAPTURED', text: '',
    });
  });

  it('returns the current page language and URL', () => {
    setupPage();
    expect(handleMessage({ type: 'GET_PAGE_LANG' }, document, window)).toEqual({
      type: 'PAGE_LANG', url: document.URL, lang: { lang: 'en', confidence: 'low' }, jobLike: false,
    });
    document.body.textContent = '欢迎加入我们的团队，参与开发招聘系统。'.repeat(2);
    expect(handleMessage({ type: 'GET_PAGE_LANG' }, document, window)).toMatchObject({
      lang: { lang: 'zh', confidence: 'high' },
    });
  });

  it('says whether the page looks like a JD from its headings (block elements become separate lines)', () => {
    document.body.innerHTML = '<nav>首页</nav><h3>岗位职责</h3><p>参与大模型应用的后端开发</p><h3>任职要求</h3><ul><li>熟悉 Python</li></ul><script>var 岗位职责 = 1;</script>';
    expect(handleMessage({ type: 'GET_PAGE_LANG' }, document, window)).toMatchObject({ jobLike: true });
    document.body.innerHTML = '<h1>Engineering blog</h1><h2>Requirements</h2><p>Read the docs first.</p>';
    expect(handleMessage({ type: 'GET_PAGE_LANG' }, document, window)).toMatchObject({ jobLike: false });
  });

  it('uses the selected English JD on an otherwise Chinese page', () => {
    document.documentElement.lang = 'zh';
    document.body.textContent = '岗位职责：负责游戏评测，编写测试报告，分析用户体验。'.repeat(30);
    const jd = document.createElement('p');
    jd.textContent = 'We are looking for an engineer to build reliable systems, analyze product quality, collaborate with designers and improve the experience of our users.';
    document.body.append(jd);
    const range = document.createRange();
    range.selectNodeContents(jd);
    window.getSelection()!.addRange(range);
    expect(handleMessage({ type: 'GET_PAGE_LANG' }, document, window)).toMatchObject({
      lang: { lang: 'zh', confidence: 'high' },
    });
    expect(handleMessage({ type: 'GET_SELECTION' }, document, window)).toMatchObject({
      text: jd.textContent, lang: { lang: 'en', confidence: 'high' },
    });
  });

  it('falls back to page language for a short selection', () => {
    document.documentElement.lang = 'en';
    document.body.textContent = '负责游戏质量评测，分析玩家反馈并编写测试报告。'.repeat(5);
    const short = document.createElement('span');
    short.textContent = 'Game QA';
    document.body.append(short);
    const range = document.createRange();
    range.selectNodeContents(short);
    window.getSelection()!.addRange(range);
    expect(handleMessage({ type: 'GET_SELECTION' }, document, window)).toMatchObject({
      text: 'Game QA', lang: { lang: 'zh', confidence: 'high' },
    });
  });

  it('does not answer page queries inside an iframe', () => {
    const child = new HappyWindow();
    Object.defineProperty(child, 'top', { value: window });
    expect(child.top).not.toBe(child);
    expect(handleMessage({ type: 'GET_SELECTION' }, child.document as unknown as Document, child as unknown as Window)).toBeNull();
    expect(handleMessage({ type: 'GET_PAGE_LANG' }, child.document as unknown as Document, child as unknown as Window)).toBeNull();
  });

  it('returns a readable failure for fill requests without a focused field', () => {
    expect(handleMessage({ type: 'FILL_FIELD', fieldToken: 'stale', value: 'Name' }, document, window))
      .toMatchObject({ type: 'FILL_RESULT', ok: false, error: expect.any(String) });
  });

  it.each([null, undefined, 'GET_SELECTION', {}, { type: 'UNKNOWN' }, { type: 'FILL_FIELD', value: 42 }])(
    'ignores unrecognized or malformed messages: %j', (message) => {
      expect(handleMessage(message, document, window)).toBeNull();
    },
  );

  it.each([
    { type: 'PAGE_LANG', url: 'https://example.test', lang: { lang: 'en', confidence: 'high' } },
    { type: 'SELECTION_CAPTURED', text: 'Job', url: 'https://example.test', pageTitle: 'Careers', lang: { lang: 'en', confidence: 'high' } },
    { type: 'FIELD_FOCUSED', url: 'https://example.test', fieldToken: 'test', label: 'Name', placeholder: '', name: 'name', tag: 'input', inputType: 'text', maxLength: null, options: null },
    { type: 'FILL_RESULT', ok: true },
  ])('ignores valid messages outside the supported requests: %j', (message) => {
    const input = document.createElement('input');
    input.value = 'original';
    document.body.append(input);
    expect(isExtensionMessage(message)).toBe(true);
    expect(handleMessage(message, document, window)).toBeNull();
    expect(input.value).toBe('original');
  });
});
