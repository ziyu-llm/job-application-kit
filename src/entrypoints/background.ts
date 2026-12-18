import { isOverlayMessage } from '../contracts';
import { createRadarEngine } from '../engine/radar';
import { createClaudeModel } from '../engine/model';
import { startOverlay, toggleOverlay } from '../overlay/background';
import { readProfile, readSettings } from '../storage';
import { getEngine } from '../storage/engine-client';
import { runAnswer } from '../storage/answer-run';
import { runMatch } from '../storage/match-run';
import { realRadarCheck, runRadarCheck, writeRadarProgress, type RadarProgress } from '../storage/radar-run';

/** 后台 30 秒没事做就会被 Chrome 停掉，等着网络回应也算没事做。跑长事的时候每 20 秒动一下（ADR 0009） */
async function keepAwake<T>(work: () => Promise<T>): Promise<T> {
  const beat = setInterval(() => void browser.runtime.getPlatformInfo(), 20_000);
  try { return await work(); } finally { clearInterval(beat); }
}

/** 浮窗里点的「开始查询」。每一批都读现在的 key 和资料，中途换了就用新的 */
let checking = false;
const checkRadar = () => keepAwake(async () => {
  if (checking) return;
  checking = true;
  let now: RadarProgress = { text: '查询中…', error: '' };
  const tell = (next: Partial<RadarProgress>) => { now = { ...now, ...next }; return writeRadarProgress(now); };
  try {
  await runRadarCheck({
    fetchFirst: true, check: realRadarCheck,
    score: async jobs => {
      const { apiKey } = await readSettings();
      if (!apiKey) throw new Error('请先在「设置」里填写 Claude API key，再进行评分。');
      return createRadarEngine(createClaudeModel({ apiKey })).scoreRadarBatch({ jobs, profile: await readProfile() });
    },
    onProgress: text => void tell({ text }),
    onError: error => void tell({ error }),
  });
  } finally { checking = false; await tell({ text: null }); }
});

export default defineBackground(() => {
  // 本机存储只给插件自己的页面读，网页里的脚本读不到
  browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(console.error);

  // 点图标开关浮窗
  browser.action.onClicked.addListener(tab => void toggleOverlay(tab));
  startOverlay();

  // 马上回话、不等结果：几十秒里浮窗可能已经关了。进度和结果都存在本机，再打开就看得到
  browser.runtime.onMessage.addListener((message: unknown, sender) => {
    if (!isOverlayMessage(message)) return;
    // 这几件事要花钱，只听插件自己的页面（浮窗、主页面）的；网页里那份脚本发来的不理
    if (!sender.url?.startsWith(browser.runtime.getURL(''))) return;
    if (message.type === 'RADAR_CHECK') void checkRadar();
    if (message.type === 'ANSWER_RUN') void keepAwake(() => runAnswer(message.ask, apiKey => getEngine({ apiKey }))).catch(console.error);
    if (message.type === 'MATCH_RUN') void keepAwake(() => runMatch(message.jobId, apiKey => getEngine({ apiKey }))).catch(console.error);
  });
});
