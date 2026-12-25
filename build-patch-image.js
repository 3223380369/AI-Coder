const fs = require('fs');
const p = 'tools/image_generate.js';
let s = fs.readFileSync(p, 'utf8');
const before = s;
s = s.replace("        negative_prompt: String(args.negative || ''),", "        negative_prompt: String(args.negative || settings.imageLocalNegative || ''),");
s = s.replace("        steps: Math.min(maxSteps, Math.max(1, Number(args.steps) || 20)),", "        steps: Math.min(maxSteps, Math.max(1, Number(args.steps) || Number(settings.imageLocalSteps) || 20)),");
if (s === before) { console.log('没找到要改的两行'); process.exit(1); }
fs.writeFileSync(p, s, 'utf8');
console.log('已改：外部图片服务也吃「本地步数」和「负向提示词」两项设置');
