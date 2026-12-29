'use strict';
// 把空着的角色槽插上盘上已有的专用模型：代码子模型、嵌入模型；翻译模型指向搬走后的新位置。
const fs = require('fs');
const path = require('path');

const file = path.join(process.env.APPDATA, 'AICoder', 'settings.json');
const raw = fs.readFileSync(file, 'utf8');
const s = JSON.parse(raw);

const coder = 'D:\\codeagent\\dl\\coder3b.gguf';
const embed = 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf';
const translate = 'D:\\codeagent\\dl\\translate\\Qwen3.5-4B.Q8_0.gguf';

for (const p of [coder, embed, translate]) {
  if (!fs.existsSync(p)) throw new Error('模型文件不存在：' + p);
}

const before = {
  coderModel: s.coderModel || '',
  embeddingModel: s.embeddingModel || '',
  translateModel: s.translateModel || '',
  coderPort: s.coderPort,
  embeddingModelPresent: !!s.embeddingModel,
};

s.coderModel = coder;
if (!s.coderEngine) s.coderEngine = 'auto';
s.embeddingModel = embed;
s.translateModel = translate;

const bak = file + '.bak-rolefix-' + Date.now();
fs.writeFileSync(bak, raw, 'utf8');
fs.writeFileSync(file, JSON.stringify(s, null, 2), 'utf8');

console.log(JSON.stringify({
  before,
  after: {
    coderModel: s.coderModel,
    coderEngine: s.coderEngine,
    embeddingModel: s.embeddingModel,
    translateModel: s.translateModel,
  },
  backup: bak,
}, null, 2));
