// @vitest-environment happy-dom
// 从网页取岗位描述。岗位、公司都是虚构的
import { afterEach, describe, expect, it } from 'vitest';
import { readPageJob } from './jd';

const ZH = `<h3>岗位职责</h3><ul><li>负责园区导览机器人的语音识别服务，把识别延迟压到可用范围</li><li>和产品同事一起设计评测集，每周复盘识别错误</li></ul>
<h3>任职要求</h3><ul><li>计算机、电子信息等相关专业本科及以上学历</li><li>熟悉 Python，做过语音或文本方向的课程项目</li><li>能清楚说明自己做过的取舍，愿意写文档</li></ul>`;
const EN = `<p>Lantern Harbor builds scheduling tools for small ferry operators, and this team owns the forecasting service.</p>
<h2>What you'll do</h2><ul><li>Own the demand forecasting pipeline that feeds our weekly ferry timetable</li><li>Work with dispatchers to understand where the forecasts are wrong</li></ul>
<h2>Requirements</h2><ul><li>Bachelor's degree in computer science or equivalent practice</li><li>Comfortable with Python and SQL in a production codebase</li></ul>
<h2>Benefits</h2><ul><li>Free ferry rides</li><li>Learning budget</li></ul>`;
const set = (html: string, title = '') => { document.title = title; document.head.querySelectorAll('script').forEach(s => s.remove()); document.body.innerHTML = html; };
const ld = (data: object) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'JobPosting', ...data })}</script>`;
const read = () => readPageJob(document);
afterEach(() => set(''));

describe('取得到的', () => {
  it('中文岗位页：取到全文，一条一行，不带菜单、按钮、推荐岗位', () => {
    set(`<div class="top"><a href="/">首页</a><a href="/jobs">全部职位</a></div><div><h1>语音算法工程师（校招）</h1><div class="jd">${ZH}</div><button>立即投递</button></div>
      <div class="rec"><h3>相似职位</h3><a href="/2">数据标注实习生，负责整理客服录音并完成每日的质检任务</a></div><footer>星野科技 版权所有</footer>`);
    const { text } = read();
    expect(text).toContain('语音算法工程师（校招）'); expect(text).toContain('岗位职责\n负责园区导览机器人'); expect(text).toContain('愿意写文档');
    for (const other of ['首页', '立即投递', '数据标注', '版权所有']) expect(text).not.toContain(other);
  });
  it('英文岗位页：开头的介绍和后面的福利都在；同一页下面的网申表不带进来', () => {
    set(`<main><h1>Forecasting Engineer</h1><div>${EN}</div><form><label>First name<input></label><label>Email<input></label><label>Why do you want to join our company and what do you expect from it?<textarea></textarea></label></form></main>`);
    const { text } = read();
    expect(text).toContain('Lantern Harbor builds'); expect(text).toContain('Learning budget'); expect(text).not.toContain('First name'); expect(text).not.toContain('Why do you want');
  });
  it('列表加详情的页面，网页标题说的是列表：不用它，用描述上方的岗位名', () => {
    const page = `<h1>4,000+ 个职位：语音算法</h1><ul><li><a href="/1">数据标注实习生</a></li></ul><section><div><h2>语音算法工程师</h2><p>星野科技</p></div><div>${ZH}</div></section>`;
    set(page, '中国， (4,000+ 个在招职位) 个语音算法职位'); expect(read().text).toMatch(/^语音算法工程师\n/); expect(read().text).not.toContain('4,000');
    set(`<main><div>${ZH}</div></main>`, '2027 校招语音算法岗位 - 星野科技'); expect(read().text).toContain('星野科技');
    set(`<main><div>${EN}</div></main>`, 'Forecasting Engineer 2027 - Lantern Harbor Jobs'); expect(read().text).toContain('Lantern Harbor Jobs');
  });
  it('左边岗位列表、右边详情：只取右边那一个', () => {
    set(`<div class="list">${['检索工程师', '测试工程师', '运维工程师'].map(n => `<a href="/${n}">${n}，负责内部平台的日常建设与维护工作</a>`).join('')}</div><div class="detail"><h2>语音算法工程师</h2>${ZH}</div>`);
    const { text } = read(); expect(text).toContain('语音识别服务'); expect(text).not.toContain('检索工程师');
  });
  it('职责和要求分在两块里，也一起取', () => {
    const [duty, need] = ZH.split('<h3>任职要求</h3>');
    set(`<div><section>${duty}</section><section><h3>任职要求</h3>${need}</section><section><h3>团队介绍</h3><p>我们是一支十人的小团队，大家轮流值班并互相评审代码。</p></section></div>`);
    const { text } = read(); expect(text).toContain('语音识别服务'); expect(text).toContain('愿意写文档'); expect(text).toContain('轮流值班');
  });
  it('标题单独一块、不是 h1，里面有「订阅」两个字：照样带上；操作按钮的字不要', () => {
    set(`<div><div><div>订阅产品经理 - 会员方向（虚构港）</div><a>分享</a></div><div>${ZH}<div>立即投递</div></div></div>`);
    const { text } = read(); expect(text).toContain('订阅产品经理 - 会员方向'); expect(text).not.toContain('分享'); expect(text).not.toContain('立即投递');
  });
  it('岗位名、公司名在正文外面：把网页标题和岗位名补在最前面', () => {
    set(`<div><a href="/">首页</a><a href="/c">公司</a><h1>语音算法工程师</h1><a href="/s">收藏这个职位</a><a href="/t">立即沟通</a></div><div>${ZH}</div>`, '语音算法工程师_星野科技校招');
    expect(read().text?.split('\n').slice(0, 2)).toEqual(['语音算法工程师_星野科技校招', '岗位职责']);
  });
  it('整段放在一个 pre 或用换行分段', () => {
    set('<pre style="white-space: pre-wrap">岗位职责：\n1. 负责园区导览机器人的语音识别服务，把识别延迟压到可用范围\n2. 和产品同事一起设计评测集，每周复盘识别错误\n任职要求：\n1. 计算机、电子信息等相关专业本科及以上学历\n2. 熟悉 Python，做过语音或文本方向的课程项目</pre>');
    expect(read().text?.split('\n')).toHaveLength(6);
  });
});

describe('网页写给搜索引擎的岗位数据', () => {
  it('写明了岗位名、公司名就用；没写明是空的，不拿标题猜', () => {
    set(`<h1>Forecasting Engineer</h1><div>${EN}</div>${ld({ title: 'Forecasting Engineer', hiringOrganization: { name: 'Lantern Harbor' }, description: EN })}`);
    expect(read()).toMatchObject({ role: 'Forecasting Engineer', company: 'Lantern Harbor' });
    set(`<h1>Forecasting Engineer</h1><div>${EN}</div>`, 'Forecasting Engineer | Lantern Harbor'); expect(read()).toMatchObject({ role: '', company: '' });
  });
  it('写的是带编号的内部法人名：当没写', () => {
    set(`<h1>Forecasting Engineer</h1><div>${EN}</div>${ld({ title: 'Forecasting Engineer', hiringOrganization: { name: 'CN07 Lantern Harbor Shanghai WFOE' }, description: EN })}`);
    expect(read()).toMatchObject({ role: 'Forecasting Engineer', company: '' });
  });
  it('网页上折叠着没显示全，用岗位数据里完整的', () => {
    set(`<h1>Forecasting Engineer</h1><p>Lantern Harbor builds scheduling tools…</p><button>Show more</button>${ld({ title: 'Forecasting Engineer', description: EN })}`);
    expect(read().text).toContain('Comfortable with Python and SQL');
    expect(read().text?.split('\n').length).toBeGreaterThan(8);
  });
  it('网站换了岗位、数据还是上一个的：不用它', () => {
    set(`<h1>语音算法工程师</h1><div>${ZH}</div>${ld({ title: 'Forecasting Engineer', hiringOrganization: { name: 'Lantern Harbor' }, description: EN })}`);
    expect(read()).toMatchObject({ role: '', company: '' }); expect(read().text).toContain('语音识别服务'); expect(read().text).not.toContain('ferry');
  });
  it('换了岗位、数据没更新，旧岗位名正好是新岗位名的一部分：用网页上的', () => {
    const old = ld({ title: '语音算法工程师', hiringOrganization: { name: '旧公司' }, description: EN });
    for (const name of ['高级语音算法工程师', '语音算法工程师']) {
      set(`<h1>${name}</h1><div>${ZH}</div>${old}`, `${name} - 星野科技`);
      expect(read().text).toContain('语音识别服务'); expect(read().text).not.toContain('ferry'); expect(read().company).toBe('');
    }
    set(`<h1>高级语音算法工程师</h1><p>正在打开</p>${old}`); expect(read().text).toBeNull();
  });
  it('标签被转义过、字符串里直接换行，也读得出来', () => {
    set(`<h1>Forecasting Engineer</h1><script type="application/ld+json">{"@type":"JobPosting","title":"Forecasting Engineer","description":"${EN.replace(/</g, '&lt;').replace(/>/g, '&gt;')}"}</script>`);
    expect(read().text).toContain('Own the demand forecasting pipeline'); expect(read().text).not.toContain('<');
  });
});

describe('拿不准就不给', () => {
  it('一页有几个岗位', () => { set(`<div><div><h2>甲岗位</h2>${ZH}</div><div><h2>乙岗位</h2>${ZH.replace('语音识别', '图像检索')}</div></div>`); expect(read().text).toBeNull(); });
  it('只有岗位名的列表页、普通网页、空网页', () => {
    set('<h1>在招职位</h1><a href="/1">语音算法工程师</a><a href="/2">测试工程师</a>'); expect(read().text).toBeNull();
    set('<article><h1>渡轮时刻表怎么排</h1><p>这篇文章讲我们怎么根据潮汐安排班次，也讲了一次失败的尝试。</p></article>'); expect(read().text).toBeNull();
    set(''); expect(read().text).toBeNull();
  });
  it('后面被截断了', () => { set(`<div>${ZH}<p>我们还希望你对语音交互有长期的兴趣，并且…</p><span><a>展开</a></span></div>`); expect(read().text).toBeNull(); });
  it('写了岗位数据、但列了好几个岗位', () => { set(`<h1>Jobs</h1>${ld({ title: 'A one', description: EN })}${ld({ title: 'B two', description: ZH })}`); expect(read()).toEqual({ text: null, role: '', company: '' }); });
});
