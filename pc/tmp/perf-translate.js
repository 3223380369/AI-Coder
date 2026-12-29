// 直接调用翻译工具，验证专用翻译模型链路是否真的跑起来
const fs = require('fs');
const APP = 'D:/codeagent/pc/dist/win-unpacked/resources/app';
const tool = require(APP + '/tools/translate_text.js');
const settings = JSON.parse(fs.readFileSync(process.env.APPDATA + '/AICoder/settings.json', 'utf8'));

(async () => {
  const t0 = Date.now();
  const r = await tool.run(
    { text: 'The quick brown fox jumps over the lazy dog. 你好，世界。这是一段用来核对翻译链路的中文。', target: '简体中文' },
    { settings, workspace: 'D:/codeagent' }
  );
  const used = Date.now() - t0;
  console.log(JSON.stringify({ 耗时秒: Math.round(used / 1000), 成功: r.ok, 输出: String(r.output || '').slice(0, 800) }, null, 1));
})();
