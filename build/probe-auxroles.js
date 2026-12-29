const path = require('path');
const fs = require('fs');
const root = 'D:/codeagent/pc';
const models = require(root + '/core/models.js');
let captured = null;
models.LlamaService = class {
  constructor(name) { this.name = name; this.proc = {}; }
  async start(o) { captured = o; }
  async stop() {}
};
const aux = require(root + '/core/auxmodel.js');
const fake = 'D:/codeagent/build/fake-asr.gguf';
fs.writeFileSync(fake, 'x');
const fakeMm = 'D:/codeagent/build/fake-mmproj.gguf';
fs.writeFileSync(fakeMm, 'x');
(async () => {
  await aux.ensure({ asrModel: fake, asrMmproj: fakeMm, asrCtx: 4096, asrPort: 18111 }, 'asr');
  console.log('语音转写这一路：上下文=' + captured.ctx + '，端口=' + captured.port + '，多模态文件=' + captured.mmproj);
  await aux.ensure({ searchModel: fake, searchCtx: 6144, searchPort: 18112 }, 'search');
  console.log('联网搜索这一路：上下文=' + captured.ctx + '，端口=' + captured.port + '，多模态文件=' + (captured.mmproj || '没带'));
  await aux.ensure({ searchModel: fake, searchCtx: 0, searchPort: 18112 }, 'search');
  console.log('上下文设成 0 时：' + captured.ctx);
})();
