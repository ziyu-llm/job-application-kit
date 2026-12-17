// try-tailor 用：照 layout-en 拼好的草稿（经历标题行照原简历摆）
import { startDraft } from '../../src/contracts';
import { layoutEn, layoutZh } from './layout-en';

export const layoutDraft = startDraft(layoutEn, 'en');
export const layoutDraftZh = startDraft(layoutZh, 'zh');
