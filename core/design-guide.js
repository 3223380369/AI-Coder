'use strict';

// 界面设计规范：把一套能直接用的配色、字号、间距、圆角、阴影和交互规则固定下来，
// 做页面/按钮/卡片这类任务时自动带上，避免每次随手配色、字号乱跳、间距不成体系。
// 规范本身是数据，不写死任何业务；用户可以在设置里改主色和风格。

const PALETTE = {
  dark: {
    bg: '#0f1115',
    surface: '#171a21',
    surfaceHi: '#1f232c',
    border: '#2a2f3a',
    text: '#e8ebf0',
    textDim: '#a2aab8',
    primary: '#4c8dff',
    primaryDim: '#2f5fb0',
    success: '#38b26a',
    warning: '#d9a13b',
    danger: '#e0575b',
  },
  light: {
    bg: '#f6f7f9',
    surface: '#ffffff',
    surfaceHi: '#eef1f5',
    border: '#d8dde5',
    text: '#1b2028',
    textDim: '#5a6472',
    primary: '#2f6fe0',
    primaryDim: '#1f4fa8',
    success: '#1e8f52',
    warning: '#b47a12',
    danger: '#c8363a',
  },
};

const SCALE = {
  fontSize: { xs: 12, sm: 13, base: 14, md: 16, lg: 20, xl: 24, xxl: 32 },
  lineHeight: { tight: 1.3, normal: 1.6, loose: 1.8 },
  weight: { normal: 400, medium: 500, bold: 700 },
  space: [4, 8, 12, 16, 24, 32, 48],
  radius: { sm: 6, md: 10, lg: 14, pill: 999 },
  shadow: {
    sm: '0 1px 2px rgba(0,0,0,.18)',
    md: '0 6px 18px rgba(0,0,0,.22)',
    lg: '0 16px 40px rgba(0,0,0,.28)',
  },
  control: { height: 32, heightLg: 38, touchMin: 32 },
  layout: { contentMax: 1120, cardPadding: 16, gridGap: 16 },
};

// 这套规则是从实际界面里总结的硬要求，写进提示词让生成结果不至于“看着像但用起来别扭”。
const RULES = [
  '间距只用 4 的倍数，不要出现 5、7、13 这种随手数。',
  '字号层级不超过四级：正文 14、次要 12 或 13、标题 20 或 24、大标题 32。',
  '正文与背景的对比度要够看清；深色底不用纯黑，浅色底不用纯白。',
  '一个界面里只用一个主色，强调色只用在主按钮和当前选中项上。',
  '可点区域最小 32 像素高，图标按钮也要留够点击范围。',
  '输入框、按钮、卡片都用同一套圆角和边框色，不要每个元素各写一套。',
  '列表项之间用间距和分隔线区分，不靠粗边框堆叠。',
  '按钮要有 hover、active、disabled 三种状态；禁用态用降低透明度表达，不要改文字颜色。',
  '一屏只放一个主要动作；次要动作放弱样式，不要和主按钮同样抢眼。',
  '长文本容器限制最大宽度，避免一行拉满整屏。',
];

const FONT_STACK = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO_STACK = '"Cascadia Mono", "JetBrains Mono", Consolas, monospace';

const UI_HINT = /界面|页面|按钮|布局|样式|配色|设计|美化|前端|网页|html|css|ui|ux|卡片|表单|看板|仪表盘|暗色|深色|浅色/i;

function looksLikeUiTask(text) {
  return UI_HINT.test(String(text || ''));
}

function themeBlock(style) {
  const mode = style === 'light' ? 'light' : 'dark';
  const c = PALETTE[mode];
  return [
    '【界面规范（按这套来，不要自己另配色）】',
    '配色（' + (mode === 'dark' ? '深色' : '浅色') + '）：背景 ' + c.bg + '｜卡片 ' + c.surface + '｜卡片浮起 ' + c.surfaceHi +
      '｜边框 ' + c.border + '｜主文字 ' + c.text + '｜次文字 ' + c.textDim +
      '｜主色 ' + c.primary + '｜主色暗 ' + c.primaryDim + '｜成功 ' + c.success + '｜警告 ' + c.warning + '｜危险 ' + c.danger,
    '字号：正文 ' + SCALE.fontSize.base + '｜次要 ' + SCALE.fontSize.xs + '｜标题 ' + SCALE.fontSize.lg + '｜大标题 ' + SCALE.fontSize.xxl +
      '；行高 ' + SCALE.lineHeight.normal + '；字重 ' + SCALE.weight.normal + '/' + SCALE.weight.medium + '/' + SCALE.weight.bold,
    '间距：' + SCALE.space.join(' / '),
    '圆角：' + SCALE.radius.sm + ' / ' + SCALE.radius.md + ' / ' + SCALE.radius.lg + '，胶囊用 ' + SCALE.radius.pill,
    '阴影：' + SCALE.shadow.sm + '（小）｜' + SCALE.shadow.md + '（中）｜' + SCALE.shadow.lg + '（大，只给浮层）',
    '控件：按钮高 ' + SCALE.control.height + '，大按钮 ' + SCALE.control.heightLg + '，最小点击区 ' + SCALE.control.touchMin,
    '布局：内容区最大宽 ' + SCALE.layout.contentMax + '，卡片内边距 ' + SCALE.layout.cardPadding + '，栅格间距 ' + SCALE.layout.gridGap,
    '字体：常规 ' + FONT_STACK + '；等宽 ' + MONO_STACK,
    '硬要求：\n' + RULES.map(r => '- ' + r).join('\n'),
  ].join('\n');
}

function block(settings, userText) {
  if (settings && settings.designGuideEnabled === false) return '';
  if (!looksLikeUiTask(userText)) return '';
  return themeBlock((settings && settings.designGuideStyle) || 'dark');
}

function tokens(settings) {
  const mode = ((settings && settings.designGuideStyle) === 'light') ? 'light' : 'dark';
  return { mode, colors: PALETTE[mode], scale: SCALE, rules: RULES, font: FONT_STACK, mono: MONO_STACK };
}

module.exports = { block, tokens, themeBlock, looksLikeUiTask, PALETTE, SCALE, RULES, FONT_STACK, MONO_STACK };
