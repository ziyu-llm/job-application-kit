#!/usr/bin/env node
// 生成 README 的配图（中英文各一套），放进 docs/img/readme/<语言>/。
//   node scripts/readme-art.mjs                 全部重画
//   node scripts/readme-art.mjs --svg           只画 SVG（不用浏览器）
//   node scripts/readme-art.mjs --shots <目录>   再用真插件截图拼 gallery.webp，目录里要有 tailor.png、prep.png、board.png（2880×1800）
//
// 插图是示意图，人物、公司、岗位、分数都是虚构的；界面用词、颜色照插件（src/styles/intoai.css、GLOSSARY.md）。
// 改文字：改下面的 TEXT。动图由 hero 的同一份 SVG 逐帧画出来，需要 ffmpeg 和 Playwright 缓存里的 Chrome for Testing。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'docs/img/readme');
const args = process.argv.slice(2);
const shots = args.includes('--shots') ? resolve(args[args.indexOf('--shots') + 1]) : null;

// ---------- 颜色：四步各一个，取自插件 ----------
const C = { ink: '#1d1d1f', ink2: '#5c5c61', paper: '#ffffff', night: '#0b0b0d', card: '#1d1d1f', card2: '#2c2c2e', line: '#3a3a3c', pale: '#f5f5f7', mute: '#a1a1a6', orange: '#ff9230', blue: '#0091ff', pri: '#0071e3', green: '#30d158' };
const SANS = `-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif`;
const SERIF = `'Noto Serif SC', 'Songti SC', Georgia, 'Times New Roman', serif`;

// ---------- 文字 ----------
const TEXT = {
  zh: {
    hero: { kicker: 'CHROME 插件 · 开源', line: ['从看到岗位，', '到走进面试。'], sub: '给投 AI 岗的应届生', steps: ['收岗位', '改简历', '填网申', '准备面试'], role: ['大模型', '算法工程师'], ask: ['你的检索模块', '是怎么评测的？'], fields: ['姓名', '学校', '简历'], values: ['顾清越', '沧澜大学', '已上传'], desc: 'IntoAI，帮应届生投 AI 岗的 Chrome 插件：收岗位、改简历、填网申、准备面试' },
    collect: { title: '收进一个岗位，马上知道合不合适', url: 'jobs.example.com', role: '大模型算法工程师', company: '砚湖智能', duty: '岗位职责', fit: '很合适', saved: '已加入「待投递」', dims: ['技能', '相关经历', '学历专业', '行业领域'], btn: '改简历', desc: '左边是招聘网页，右边是 IntoAI 浮窗：匹配度 83 分，分技能、相关经历、学历专业、行业领域四项' },
    tailor: { title: '一句一句改，每句都有出处', exp: '实习经历', co: '栖岸物流科技｜算法实习生', before: ['针对手写录入、缩写混杂的收件地址，', '设计“规则预切分 + 大模型补全”的', '两段式流程，准确率由 88% 提升至 96%'], head: '修改建议', after: ['设计“规则预切分 + 大模型补全”的', '两段式流程，处理手写录入、缩写', '混杂的地址，准确率 88% 提升至 96%'], why: '修改理由', whyText: '岗位看重大模型落地，做法提到句首', src: '出处', srcText: '简历，栖岸物流科技第 1 条', yes: '采用', no: '不采用', desc: '左边是简历里的原句，右边是修改建议，写明修改理由和出处，可以采用或不采用' },
    fill: { title: '拿得准的填好，拿不准的留给你', form: '申请职位', fields: ['姓名', '邮箱', '学校', '实习经历'], values: ['顾清越', 'qingyue.gu@example.com', '沧澜大学，人工智能硕士', '栖岸物流科技，算法实习生'], miss: '期望薪资', submit: '提交申请', you: '这一下由你来点', done: '已填好', check: '请检查后再提交', lack: '资料中缺少此项', add: '去补充', file: '顾清越_简历.pdf', up: '已上传', desc: '网申表里姓名、邮箱、学校、实习经历已填好，期望薪资资料里没有所以留空，提交由用户自己点' },
    prep: { title: '每道模拟题，都说明为什么会问', cards: [{ tag: '项目深挖', q: ['混合检索比单用', '向量检索好在哪？', '你怎么证明？'], from: '出自面经', basis: '问了检索怎么评测' }, { tag: '技术基础', q: ['微调大模型时，', '怎么判断模型', '真的变好了？'], from: '岗位描述写了', basis: '自己微调过大模型' }, { tag: '你的短板', q: ['你没做过多机', '多卡训练，怎么', '看这个差距？'], from: '差距', basis: '没有分布式训练经历' }], desc: '三张模拟面试题卡片，依据分别来自面经、岗位描述和你的短板' },
    honest: { title: '有出处才写进正文', src: ['你的简历', '你填的资料', '岗位描述', '面经'], yes: '找得到出处', yesOut: '写进正文', yesSub: '简历、面试回答', no: '找不到出处', noOut: '可自行补充', noSub: '加不加，由你决定', desc: '简历、资料、岗位描述、面经里找得到出处的写进正文，找不到的放进可自行补充，由用户决定' },
    privacy: { title: '数据留在你的电脑上', home: '你的电脑', items: ['简历和资料', '岗位和面经', '生成的内容', 'API key'], none: '没有服务器，没有账号', to: ['Claude API', '三家招聘官网', '你打开的网申页'], when: ['生成内容、识别简历时', '查新岗位，只带搜索条件', '你点「自动填写」之后'], desc: '数据都存在本机，只有三种情况会发出去：调用 Claude API、到 NVIDIA Intel Apple 官网查新岗位、填写你打开的网申页' },
    gallery: { title: '真实界面', sub: '截图来自插件，示例数据都是虚构的' },
  },
  en: {
    hero: { kicker: 'CHROME EXTENSION · OPEN SOURCE', line: ['From job post', 'to interview.'], sub: 'For new grads applying to AI roles', steps: ['Save', 'Tailor', 'Fill', 'Prep'], role: ['LLM', 'Engineer'], ask: ['How did you', 'evaluate retrieval?'], fields: ['Name', 'School', 'Resume'], values: ['Qingyue Gu', 'Canglan Univ.', 'Uploaded'], desc: 'IntoAI, a Chrome extension for new grads applying to AI roles: save jobs, tailor your resume, fill applications, prep for interviews' },
    collect: { title: 'Save a job, see how well you match', url: 'jobs.example.com', role: 'LLM Engineer', company: 'Yanhu AI', duty: 'Responsibilities', fit: 'Great fit', saved: 'Added to “To apply”', dims: ['Skills', 'Experience', 'Education', 'Domain'], btn: 'Tailor resume', desc: 'A job page on the left and the IntoAI overlay on the right: match score 83, split into skills, experience, education and domain' },
    tailor: { title: 'Line-by-line edits, each with a source', exp: 'Experience', co: 'Qi’an Logistics | Algorithm Intern', before: ['For handwritten, abbreviated addresses,', 'designed a two-step “rules + LLM” parser,', 'raising accuracy from 88% to 96%'], head: 'Suggestion', after: ['Designed a two-step “rules + LLM”', 'parser for handwritten, abbreviated', 'addresses; accuracy rose 88% to 96%'], why: 'Why', whyText: 'The job asks for applied LLM work', src: 'Source', srcText: 'Resume, Qi’an Logistics, bullet 1', yes: 'Accept', no: 'Dismiss', desc: 'The original resume line on the left, the suggested edit on the right with its reason and source, to accept or dismiss' },
    fill: { title: 'Fills what it knows, leaves the rest to you', form: 'Apply', fields: ['Name', 'Email', 'School', 'Experience'], values: ['Qingyue Gu', 'qingyue.gu@example.com', 'Canglan University, MS in AI', 'Qi’an Logistics, Algorithm Intern'], miss: 'Expected salary', submit: 'Submit', you: 'This click is yours', done: 'Filled', check: 'Review before you submit', lack: 'Not in your profile', add: 'Add', file: 'Qingyue_Gu.pdf', up: 'Uploaded', desc: 'An application form with name, email, school and experience filled in; expected salary is left blank because it is not in the profile; the user clicks submit' },
    prep: { title: 'Every mock question says why it’s asked', cards: [{ tag: 'Project', q: ['Why is hybrid', 'retrieval better?', 'Can you prove it?'], from: 'From interview notes', basis: 'Asked about retrieval' }, { tag: 'Technical', q: ['After fine-tuning,', 'how do you know', 'it got better?'], from: 'From the job post', basis: 'Has fine-tuned an LLM' }, { tag: 'Your gap', q: ['You haven’t done', 'multi-node training.', 'How do you see it?'], from: 'Gap', basis: 'No distributed training' }], desc: 'Three mock interview cards, based on interview notes, the job post, and a gap in your background' },
    honest: { title: 'No source, not in the text', src: ['Your resume', 'Your profile', 'Job post', 'Interview notes'], yes: 'Has a source', yesOut: 'Goes in the text', yesSub: 'Resume, interview answers', no: 'No source', noOut: 'Yours to add', noSub: 'You decide', desc: 'Statements backed by your resume, profile, the job post or interview notes go into the text; anything else is only suggested and you decide' },
    privacy: { title: 'Your data stays on your computer', home: 'Your computer', items: ['Resume, profile', 'Jobs, notes', 'Generated text', 'API key'], none: 'No server, no account', to: ['Claude API', '3 career sites', 'The form you opened'], when: ['To generate or read a resume', 'New jobs: search terms only', 'After you click autofill'], desc: 'Everything is stored locally. Data leaves in three cases only: calls to the Claude API, searches on NVIDIA, Intel and Apple career sites, and filling the form you opened' },
    gallery: { title: 'The real thing', sub: 'Actual extension screens (Chinese UI), fictional data' },
  },
};

// ---------- 画图小工具 ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r = (x, y, w, h, rx, fill, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${more}/>`;
const tx = (x, y, s, size, fill, weight = 400, more = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" ${more}>${esc(s)}</text>`;
const lines = (x, y, arr, size, gap, fill, weight = 400, more = '') => arr.map((s, i) => tx(x, y + i * gap, s, size, fill, weight, more)).join('');
const bar = (x, y, w, fill, h = 10) => r(x, y, w, h, h / 2, fill);
const tick = (cx, cy, rad, fill, ink) => `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${fill}"/><path d="M${cx - rad * .42} ${cy + rad * .04}l${rad * .3} ${rad * .32}l${rad * .56} ${-rad * .64}" fill="none" stroke="${ink}" stroke-width="${rad * .22}" stroke-linecap="round" stroke-linejoin="round"/>`;
const ring = (cx, cy, rad, pct, color, track, sw, id = '') => { const len = 2 * Math.PI * rad; return `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="none" stroke="${track}" stroke-width="${sw}"/><circle ${id && `id="${id}" data-len="${len}" data-pct="${pct}"`} cx="${cx}" cy="${cy}" r="${rad}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${len * pct} ${len}" transform="rotate(-90 ${cx} ${cy})"/>`; };
const mid = 'text-anchor="middle"';
/** 卡片：先一块错开的淡影，再是卡片本身（不用滤镜，GitHub 上更稳） */
const card = (id, x, y, w, h, rot, fill, body, rx = 22, shade = .16) => `<g transform="translate(${x} ${y}) rotate(${rot} ${w / 2} ${h / 2})"><g id="${id}">${r(7, 10, w, h, rx, '#000', `opacity="${shade}"`)}${r(0, 0, w, h, rx, fill)}${body}</g></g>`;
const svg = (h, bg, desc, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${h}" viewBox="0 0 1200 ${h}" role="img" aria-labelledby="t" font-family="${SANS}">
<title id="t">${esc(desc)}</title>
<defs><clipPath id="frame"><rect width="1200" height="${h}" rx="30"/></clipPath></defs>
<g clip-path="url(#frame)">
${r(0, 0, 1200, h, 0, bg)}
${body}
</g>
</svg>
`;
const board = (h, bg, accent, ink, title, desc, body) => svg(h, bg, desc, `${r(60, 54, 48, 8, 4, accent)}${tx(60, 116, title, 42, ink, 600)}${body}`);

// ---------- 首图 ----------
function hero(T) {
  const t = T.hero; const on = '#1d1d1f';
  const colors = [C.orange, C.paper, C.blue, C.green];
  const tag = (i, fill) => tx(24, 40, `${i + 1}  ${t.steps[i]}`, 21, fill, 600);
  const c1 = tag(0, on) + lines(24, 92, t.role, 25, 33, on, 700) + ring(212, 112, 38, .86, on, 'rgba(0,0,0,.18)', 9, 'score') + tx(212, 121, '86', 26, on, 700, mid) + bar(24, 152, 92, 'rgba(0,0,0,.28)') + bar(24, 170, 60, 'rgba(0,0,0,.28)');
  const c2 = tag(1, on) + bar(24, 64, 112, '#1d1d1f', 11) + bar(24, 88, 214, '#d2d2d7') + `<g id="mark">${r(16, 106, 236, 48, 9, '#cfe6ff')}</g>` + bar(24, 116, 218, '#0071e3') + bar(24, 134, 160, '#0071e3') + bar(24, 166, 190, '#d2d2d7') + `<g id="ok">${tick(246, 36, 17, C.pri, '#fff')}</g>`;
  const c3 = tag(2, '#fff') + t.fields.map((f, i) => `${tx(24, 80 + i * 42, f, 18, '#fff', 500)}${r(102, 58 + i * 42, 150, 32, 9, '#fff')}<g id="f${i}">${tx(111, 80 + i * 42, t.values[i], 17, on, 500)}${tick(236, 74 + i * 42, 9, C.green, '#fff')}</g>`).join('');
  const c4 = tag(3, on) + r(20, 58, 232, 92, 14, 'rgba(255,255,255,.92)') + lines(36, 95, t.ask, 22, 32, on, 600) + `<g id="dots">${[0, 1, 2].map((i) => `<circle cx="${32 + i * 22}" cy="172" r="6.5" fill="${on}" opacity="${i ? .28 : 1}"/>`).join('')}</g>`;
  return svg(480, C.night, t.desc, `
${tx(64, 76, t.kicker, 18, C.mute, 500, 'letter-spacing="1.6"')}
${r(64, 96, 48, 6, 3, C.orange)}
${tx(60, 190, 'IntoAI', 88, '#f5f5f7', 700, 'letter-spacing="-2.5"')}
${lines(64, 260, t.line, 42, 54, '#f5f5f7', 600)}
${tx(64, 362, t.sub, 23, C.mute)}
${t.steps.map((s, i) => `<circle cx="${70 + i * 118}" cy="418" r="6.5" fill="${colors[i]}"/>${tx(84 + i * 118, 425, s, 20, '#f5f5f7', 500)}`).join('')}
${card('c1', 590, 48, 276, 194, -4, C.orange, c1, 24, .4)}
${card('c2', 878, 34, 276, 194, 3.5, C.paper, c2, 24, .4)}
${card('c3', 604, 252, 276, 194, 3, C.blue, c3, 24, .4)}
${card('c4', 890, 240, 276, 194, -3.5, C.green, c4, 24, .4)}`);
}

// ---------- 六张说明图 ----------
function collect(T) {
  const t = T.collect; const s = [88, 74, 90, 80];
  const page = r(0, 0, 680, 52, 22, '#ececf0') + r(0, 30, 680, 22, 0, '#ececf0') + [C.orange, '#ffd60a', C.green].map((c, i) => `<circle cx="${28 + i * 24}" cy="26" r="7" fill="${c}"/>`).join('') + r(112, 12, 300, 29, 14, '#fff') + tx(130, 33, t.url, 18, C.ink2)
    + tx(40, 112, t.role, 34, C.ink, 700) + tx(40, 148, t.company, 22, C.ink2) + tx(40, 204, t.duty, 23, C.ink, 600)
    + [400, 350, 420].map((w, i) => `<circle cx="48" cy="${235 + i * 34}" r="4.5" fill="${C.ink2}"/>${bar(66, 229 + i * 34, w, '#d2d2d7', 12)}`).join('') + bar(40, 340, 250, '#e4e4e9', 12);
  const pop = tx(28, 44, 'IntoAI', 21, '#f5f5f7', 600) + ring(82, 122, 46, .83, C.blue, C.card2, 10) + tx(82, 134, '83', 34, '#fff', 700, mid) + tx(150, 117, t.fit, 27, '#fff', 600) + tx(150, 149, t.saved, 19, C.mute)
    + t.dims.map((d, i) => tx(28, 211 + i * 37, d, 20, C.mute) + bar(136, 200 + i * 37, 170, C.card2, 8) + bar(136, 200 + i * 37, 170 * s[i] / 100, C.blue, 8) + tx(352, 211 + i * 37, s[i], 20, '#fff', 600, 'text-anchor="end"')).join('')
    + r(28, 348, 324, 46, 14, C.pri) + tx(190, 378, t.btn, 21, '#fff', 600, mid);
  return board(610, '#fff0e0', C.orange, C.ink, t.title, t.desc, card('page', 66, 170, 680, 380, -1.5, '#fff', page, 22, .1) + card('pop', 742, 154, 380, 418, 2, C.card, pop, 26, .16));
}
function tailor(T) {
  const t = T.tailor;
  const paper = tx(250, 60, TEXT.zh === T ? '顾清越' : 'Qingyue Gu', 31, C.ink, 700, `${mid} font-family="${SERIF}"`) + bar(140, 80, 220, '#d2d2d7', 8) + tx(34, 134, t.exp, 24, C.ink, 700, `font-family="${SERIF}"`) + r(34, 146, 432, 2, 0, C.ink) + tx(34, 182, t.co, 21, C.ink, 700, `font-family="${SERIF}"`)
    + r(26, 200, 448, 118, 10, '#cfe6ff') + lines(40, 232, t.before, 21, 35, C.ink, 400, `font-family="${SERIF}"`) + bar(40, 340, 410, '#d2d2d7') + bar(40, 362, 330, '#d2d2d7');
  const sug = tx(30, 48, t.head, 23, '#fff', 600) + lines(30, 98, t.after, 23, 36, '#fff', 600) + tx(30, 216, t.why, 18, C.mute) + tx(30, 244, t.whyText, 21, '#f5f5f7') + tx(30, 284, t.src, 18, C.mute) + tx(30, 312, t.srcText, 21, '#f5f5f7')
    + r(30, 338, 200, 46, 23, C.pri) + tx(130, 368, t.yes, 21, '#fff', 600, mid) + r(242, 338, 200, 46, 23, C.card2) + tx(342, 368, t.no, 21, '#fff', 600, mid);
  return board(610, C.night, C.blue, '#f5f5f7', t.title, t.desc, card('paper', 66, 164, 500, 400, 0, '#fff', paper, 14, 0)
    + `<path d="M544 423H596q22 0 22-22V233q0-22 22-22h24" fill="none" stroke="${C.blue}" stroke-width="3" stroke-dasharray="8 7"/>` + card('sug', 664, 164, 474, 408, 0, C.card, sug, 26, 0) + `<circle cx="664" cy="211" r="8" fill="${C.blue}"/>`);
}
function fill(T) {
  const t = T.fill;
  const form = tx(36, 54, t.form, 29, C.ink, 700) + t.fields.map((f, i) => tx(36, 102 + i * 54, f, 20, C.ink2) + r(190, 76 + i * 54, 432, 41, 10, '#eef6ff', `stroke="#9fd0ff" stroke-width="1.5"`) + tx(206, 103 + i * 54, t.values[i], 20, C.ink, 500) + tick(596, 96 + i * 54, 12, C.green, '#fff')).join('')
    + tx(36, 318, t.miss, 20, C.ink2) + r(190, 292, 432, 41, 10, '#fff', `stroke="${C.orange}" stroke-width="2.5" stroke-dasharray="8 6"`)
    + r(36, 356, 170, 46, 12, '#e4e4e9') + tx(121, 386, t.submit, 21, C.ink, 600, mid) + `<path d="M252 379h-30m9-9l-9 9l9 9" fill="none" stroke="#b25000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` + tx(264, 386, t.you, 21, '#b25000', 600);
  const pop = tx(28, 46, 'IntoAI', 21, '#f5f5f7', 600) + r(22, 68, 336, 98, 18, C.card2) + `<circle cx="72" cy="117" r="27" fill="none" stroke="${C.green}" stroke-width="5"/><path d="M60 118l9 9l16-19" fill="none" stroke="${C.green}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` + tx(116, 111, t.done, 25, '#fff', 600) + tx(116, 142, t.check, 19, C.mute)
    + tx(28, 212, t.miss, 22, '#fff', 600) + tx(28, 241, t.lack, 19, C.orange) + tx(352, 226, t.add, 20, '#2997ff', 600, 'text-anchor="end"') + r(28, 260, 324, 1.5, 0, C.line) + tx(28, 298, t.file, 22, '#fff', 600) + tx(28, 327, t.up, 19, C.mute);
  return board(620, '#dff0ff', C.blue, C.ink, t.title, t.desc, card('form', 66, 162, 660, 426, -1.2, '#fff', form, 22, .1) + card('pop', 752, 184, 380, 356, 2, C.card, pop, 26, .16));
}
function prep(T) {
  const t = T.prep; const pos = [[64, 178, -3.5, '#fff', C.ink, C.ink2, '#e9e9ee'], [428, 160, 1.5, C.card, '#fff', C.mute, C.card2], [792, 178, 4, C.green, C.ink, '#0d3a19', 'rgba(255,255,255,.5)']];
  return board(580, '#def7e5', C.green, C.ink, t.title, t.desc, t.cards.map((c, i) => { const [x, y, rot, bg, ink, sub, chip] = pos[i]; const w = 30 + [...c.tag].reduce((n, ch) => n + (ch > '⺀' ? 20 : 11), 0);
    return card(`q${i}`, x, y, 340, 350, rot, bg, r(26, 28, w, 38, 19, chip) + tx(26 + w / 2, 54, c.tag, 19, ink, 600, mid) + lines(26, 118, c.q, 29, 42, ink, 700) + r(26, 250, 288, 1.5, 0, sub, 'opacity=".4"') + tx(26, 284, c.from, 19, sub) + tx(26, 316, c.basis, 22, ink, 600), 26, .13); }).join(''));
}
function honest(T) {
  const t = T.honest;
  const row = (y, color, label, out, sub, dash) => `<path d="M560 350C640 350 620 ${y} 700 ${y}" fill="none" stroke="${color}" stroke-width="4" ${dash ? 'stroke-dasharray="9 8"' : ''}/>` + r(700, y - 66, 432, 132, 24, dash ? C.card : color, dash ? `stroke="${color}" stroke-width="2.5" stroke-dasharray="9 8"` : '') + tx(730, y - 27, label, 20, dash ? color : '#0d3a19', 600) + tx(730, y + 12, out, 30, dash ? '#fff' : C.ink, 700) + tx(730, y + 44, sub, 20, dash ? C.mute : '#0d3a19');
  return board(540, C.night, C.green, '#f5f5f7', t.title, t.desc, t.src.map((s, i) => { const y = 176 + i * 80; return `<path d="M340 ${y + 30}C430 ${y + 30} 420 350 500 350" fill="none" stroke="${C.line}" stroke-width="3"/>` + r(66, y, 274, 62, 18, C.card2) + `<circle cx="96" cy="${y + 31}" r="7" fill="${[C.orange, C.blue, C.paper, C.green][i]}"/>` + tx(118, y + 39, s, 23, '#fff', 500); }).join('')
    + row(258, C.green, t.yes, t.yesOut, t.yesSub, false) + row(420, C.orange, t.no, t.noOut, t.noSub, true) + `<circle cx="530" cy="350" r="40" fill="#fff"/>` + `<circle cx="526" cy="346" r="13" fill="none" stroke="${C.ink}" stroke-width="5"/><path d="M536 356l11 11" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/>`);
}
function privacy(T) {
  const t = T.privacy; const colors = [C.orange, C.blue, C.green];
  return board(560, '#f0f0f4', C.blue, C.ink, t.title, t.desc, r(66, 166, 470, 344, 28, C.card) + tx(98, 214, t.home, 25, '#fff', 600) + t.items.map((s, i) => { const x = 94 + (i % 2) * 212; const y = 240 + Math.floor(i / 2) * 100; return r(x, y, 200, 84, 18, C.card2) + tx(x + 100, y + 50, s, 21, '#fff', 500, mid); }).join('') + tx(98, 478, t.none, 20, C.mute)
    + t.to.map((s, i) => { const y = 166 + i * 120; return `<path d="M548 ${y + 52}h108m-12 -11l12 11l-12 11" fill="none" stroke="${colors[i]}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>` + r(676, y, 458, 104, 22, '#fff') + r(676, y + 26, 7, 52, 3, colors[i]) + tx(708, y + 46, s, 25, C.ink, 600) + tx(708, y + 78, t.when[i], 20, C.ink2); }).join(''));
}

const DRAW = { hero, collect, tailor, fill, prep, honest, privacy };
for (const lang of ['zh', 'en']) {
  mkdirSync(join(outDir, lang), { recursive: true });
  for (const [name, draw] of Object.entries(DRAW)) writeFileSync(join(outDir, lang, `${name}.svg`), draw(TEXT[lang]).replace(/[ \t]+$/gm, ''));
}
console.log('SVG 已画好');
if (args.includes('--svg')) process.exit(0);

// ---------- 动图：前 2.4 秒停住 → 卡片退场 → 一张张进来 → 回到第一帧 ----------
const FPS = 20; const SECONDS = 7; const HOLD = 2.4; const LANGS = ['zh', 'en'];
/** 在页面里跑：把时间 t 的样子摆好（中英文两张图同时摆） */
const POSE = `(t) => document.querySelectorAll('svg').forEach((svg) => {
  const $ = (id) => svg.querySelector('#' + id);
  const clamp = (x) => Math.max(0, Math.min(1, x)); const ease = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const from = [[-34, -22], [40, -26], [-34, 30], [40, 30]];
  const inside = (a, b) => t < ${HOLD} + .5 ? 1 : ease((t - a) / (b - a));
  from.forEach(([dx, dy], i) => {
    const el = $('c' + (i + 1)); const start = 3 + i * .65;
    let p = 1;
    if (t >= ${HOLD}) p = t < ${HOLD} + .45 ? 1 - clamp((t - ${HOLD}) / .45) : t < start ? 0 : ease((t - start) / .6);
    el.setAttribute('opacity', p); el.setAttribute('transform', 'translate(' + dx * (1 - p) + ' ' + dy * (1 - p) + ')');
  });
  const score = $('score'); score.setAttribute('stroke-dasharray', score.dataset.len * score.dataset.pct * inside(3.2, 4.1) + ' ' + score.dataset.len);
  const g = inside(4.0, 4.6); $('mark').setAttribute('transform', 'translate(' + 16 * (1 - g) + ' 0) scale(' + Math.max(g, .001) + ' 1)');
  $('ok').setAttribute('opacity', inside(4.45, 4.75));
  [0, 1, 2].forEach((i) => $('f' + i).setAttribute('opacity', inside(4.6 + i * .28, 4.85 + i * .28)));
})`;
/** 圆角：GIF 的透明只有「透」和「不透」两种，所以四个角先涂成图里没有的洋红（不做抗锯齿），存完再把洋红标成透明 */
const KEY = [255, 0, 255];
const corners = [[0, 0, 1, 1], [1200, 0, -1, 1], [0, 480, 1, -1], [1200, 480, -1, -1]].map(([x, y, sx, sy]) => `<path transform="translate(${x} ${y}) scale(${sx} ${sy})" d="M0 0H30A30 30 0 0 0 0 30z" fill="rgb(${KEY})" shape-rendering="crispEdges"/>`).join('');
function keyToTransparent(gif) {
  const size = 2 << (gif[10] & 7); let key = -1; let best = Infinity;
  for (let i = 0; i < size; i++) { const d = KEY.reduce((n, v, c) => n + Math.abs(v - gif[13 + i * 3 + c]), 0); if (d < best) { best = d; key = i; } }
  if (best > 12) throw new Error('调色板里没有洋红，圆角没法变透明');
  let at = 13 + size * 3;
  const skip = () => { while (gif[at]) at += gif[at] + 1; at++; };
  while (gif[at] !== 0x3b) {
    if (gif[at] === 0x21) { if (gif[at + 1] === 0xf9) { gif[at + 3] |= 1; gif[at + 6] = key; } at += 2; skip(); } else { const local = gif[at + 9]; at += 10 + (local & 0x80 ? 3 * (2 << (local & 7)) : 0) + 1; skip(); }
  }
  return gif;
}
const work = mkdtempSync(join(tmpdir(), 'jak-art-'));
const { chrome, cdp } = await launch();
try {
  const tab = await openTab(cdp, 1200, 480 * LANGS.length, 1);
  await setHtml(tab, `<style>body{margin:0}svg{display:block}</style>${LANGS.map((lang) => readFileSync(join(outDir, lang, 'hero.svg'), 'utf8').replace('<g clip-path="url(#frame)">', '<g>').replace('</svg>', `${corners}</svg>`)).join('')}`);
  let still = null;
  for (let f = 0; f < FPS * SECONDS; f++) {
    const t = f / FPS; const settled = t < HOLD || t > 5.7;
    if (!settled || !still) await evaluate(tab, `(${POSE})(${settled ? 0 : t})`);
    const shot = settled && still ? still : Buffer.from((await tab.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data, 'base64');
    if (settled) still = shot;
    writeFileSync(join(work, `${String(f).padStart(4, '0')}.png`), shot);
  }
  LANGS.forEach((lang, i) => {
    const file = join(outDir, lang, 'hero.gif');
    const done = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(work, '%04d.png'), '-vf', `crop=1200:480:0:${480 * i},split[a][b];[a]palettegen=max_colors=255:reserve_transparent=0:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, '-gifflags', '-transdiff', '-loop', '0', file], { encoding: 'utf8' });
    if (done.status !== 0) throw new Error(`ffmpeg 失败：${done.stderr}`);
    const gif = keyToTransparent(readFileSync(file)); writeFileSync(file, gif);
    console.log(`动图：${file}，${(gif.length / 1e6).toFixed(1)} MB`);
  });
  if (shots) {
    const img = (name) => `data:image/png;base64,${readFileSync(join(shots, name)).toString('base64')}`;
    for (const lang of ['zh', 'en']) {
      const t = TEXT[lang].gallery; const tab = await openTab(cdp, 1200, 800, 1.5);
      await tab.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      await setHtml(tab, `<style>body{margin:0}.f{position:relative;width:1200px;height:800px;border-radius:30px;overflow:hidden;background:#dff0ff;font-family:${SANS.replace(/"/g, "'")}}h1{position:absolute;left:60px;top:66px;margin:0;font-size:42px;font-weight:600;color:#1d1d1f;line-height:60px}p{position:absolute;left:60px;top:128px;margin:0;font-size:21px;color:#5c5c61}i{position:absolute;left:60px;top:54px;width:48px;height:8px;border-radius:4px;background:#0091ff}img{position:absolute;border-radius:16px;box-shadow:0 18px 44px rgba(10,40,80,.28)}</style><div class="f"><i></i><h1>${t.title}</h1><p>${t.sub}</p><img src="${img('board.png')}" style="width:600px;left:640px;top:54px;transform:rotate(4deg)"><img src="${img('prep.png')}" style="width:600px;left:650px;top:424px;transform:rotate(-3deg)"><img src="${img('tailor.png')}" style="width:800px;left:44px;top:210px;transform:rotate(-1.5deg)"></div>`);
      await evaluate(tab, 'Promise.all([...document.images].map((i) => i.decode())).then(() => 1)');
      const png = await tab.send('Page.captureScreenshot', { format: 'webp', quality: 90 });
      writeFileSync(join(outDir, lang, 'gallery.webp'), Buffer.from(png.data, 'base64'));
    }
    console.log('真实界面拼图已画好');
  }
} finally {
  cdp.close(); chrome.kill(); await sleep(300); rmSync(work, { recursive: true, force: true });
}
process.exit(0);

// ---------- 浏览器小工具（和 shot-extension.mjs 一样，只用 Node 自带的 WebSocket） ----------
function sleep(ms) { return new Promise((ok) => setTimeout(ok, ms)); }
async function launch() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const bin = (existsSync(cache) ? readdirSync(cache) : []).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
    .flatMap((d) => ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64'].map((a) => join(cache, d, a, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'))).find(existsSync);
  if (!bin) throw new Error('没找到 Chrome for Testing，装一个：npx playwright install chromium');
  const child = spawn(bin, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(work, 'profile')}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  const portFile = join(work, 'profile/DevToolsActivePort');
  let parts = [];
  for (let i = 0; i < 100 && parts.length < 2; i++) { await sleep(100); if (existsSync(portFile)) parts = readFileSync(portFile, 'utf8').trim().split('\n'); }
  const ws = new WebSocket(`ws://127.0.0.1:${parts[0]}${parts[1]}`); const waiting = new Map(); let next = 1;
  ws.onmessage = (e) => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); m.error ? w.bad(new Error(m.error.message)) : w.ok(m.result); };
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('连不上 Chrome')); });
  return { chrome: child, cdp: { send: (method, params = {}, sessionId) => new Promise((ok, bad) => { const id = next++; waiting.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }), close: () => ws.close() } };
}
async function openTab(client, width, height, scale) {
  const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
  const tab = { send: (m, p) => client.send(m, p, sessionId) };
  await tab.send('Page.enable');
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  return tab;
}
async function setHtml(tab, html) { const { frameTree } = await tab.send('Page.getFrameTree'); await tab.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: `<!doctype html><meta charset="utf-8">${html}` }); }
async function evaluate(tab, expression) { const out = await tab.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description ?? '页面脚本出错'); return out.result.value; }
