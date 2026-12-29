'use strict';

// 取整套界面规范：配色、字号、间距、圆角、阴影与硬性规则，
// 并直接给出一份可粘进页面的样式变量，省得每次自己配。
const guide = require('../core/design-guide');

module.exports = {
  name: 'design_guide',
  description: '取项目的界面设计规范：配色、字号、间距、圆角、阴影、字体与硬性规则，并给出一份可直接用的样式变量。做页面、按钮、卡片、表格时先取它再动手。',
  parameters: {
    type: 'object',
    properties: {
      style: { type: 'string', enum: ['dark', 'light'], description: '要深色还是浅色，默认跟随设置' },
    },
    required: [],
  },
  async run(args, ctx) {
    const settings = Object.assign({}, ctx.settings || {});
    if (args && (args.style === 'dark' || args.style === 'light')) settings.designGuideStyle = args.style;
    const t = guide.tokens(settings);
    const c = t.colors;
    const s = t.scale;
    const vars = [
      ':root {',
      '  --bg: ' + c.bg + ';',
      '  --surface: ' + c.surface + ';',
      '  --surface-hi: ' + c.surfaceHi + ';',
      '  --border: ' + c.border + ';',
      '  --text: ' + c.text + ';',
      '  --text-dim: ' + c.textDim + ';',
      '  --primary: ' + c.primary + ';',
      '  --primary-dim: ' + c.primaryDim + ';',
      '  --success: ' + c.success + ';',
      '  --warning: ' + c.warning + ';',
      '  --danger: ' + c.danger + ';',
      '  --radius-sm: ' + s.radius.sm + 'px;',
      '  --radius-md: ' + s.radius.md + 'px;',
      '  --radius-lg: ' + s.radius.lg + 'px;',
      '  --shadow-sm: ' + s.shadow.sm + ';',
      '  --shadow-md: ' + s.shadow.md + ';',
      '  --font: ' + t.font + ';',
      '  --mono: ' + t.mono + ';',
      '}',
    ].join('\n');
    return {
      ok: true,
      output: guide.themeBlock(t.mode) + '\n\n可直接用的样式变量：\n' + vars,
    };
  },
};
