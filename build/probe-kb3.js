// 定位知识库检索慢在哪：分别计时「单次嵌入」和「完整检索」
const app = require('electron').app;
const fs = require('fs');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');
app.commandLine.appendSwitch('disable-gpu');
const out = [];
const say = (a, b) => out.push('【' + a + '】' + b);

app.whenReady().then(async () => {
  let svc = null;
  let kbDir = '', backup = '';
  try {
    store.init(app);
    const kb = require(P + 'core/kb');
    kbDir = kb.kbDir();
    backup = kbDir + '.probe-bak-' + Date.now();
    if (fs.existsSync(kbDir)) fs.cpSync(kbDir, backup, { recursive: true });
    else fs.mkdirSync(kbDir, { recursive: true });
    kb.clearAll();

    const models = require(P + 'core/models');
    svc = new models.LlamaService('embed');
    const r = await svc.start({ model: 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf', ctx: 2048, threads: 6, batch: 512, kind: 'embed', loadTimeoutSec: 180 });
    say('服务', '端口 ' + r.port + '，地址 ' + r.base);

    let t0 = Date.now();
    await kb.addDoc({ title: '差旅报销规定', text: '公司差旅报销规定：\n一、市内交通凭票报销，单次不超过八十元。\n二、高铁二等座可报销，一等座需部门经理审批。\n三、住宿标准每晚上限四百元，超标部分自理。\n', base: svc.base });
    say('入库', Math.round(Date.now() - t0) + ' 毫秒');

    t0 = Date.now();
    const v = await kb.embed(['出差住酒店一晚上最多报多少'], svc.base);
    say('直接调嵌入', Math.round(Date.now() - t0) + ' 毫秒，返回 ' + (v ? v.length : 0) + ' 条');

    t0 = Date.now();
    const hits = await kb.search('出差住酒店一晚上最多报多少', svc.base, 3);
    say('第一次完整检索', Math.round(Date.now() - t0) + ' 毫秒，命中 ' + hits.length);

    t0 = Date.now();
    const hits2 = await kb.search('出差住酒店一晚上最多报多少', svc.base, 3);
    say('第二次完整检索', Math.round(Date.now() - t0) + ' 毫秒，命中 ' + hits2.length);

    const vecs = JSON.parse(fs.readFileSync(path.join(kbDir, 'vectors.json'), 'utf8'));
    const k = Object.keys(vecs);
    say('向量库', k.length + ' 篇；每篇段数 ' + k.map(x => (vecs[x] || []).length).join(','));
  } catch (e) {
    say('出错', String(e && e.stack || e).slice(0, 400));
  }
  try {
    if (backup && fs.existsSync(backup)) {
      fs.rmSync(kbDir, { recursive: true, force: true });
      fs.cpSync(backup, kbDir, { recursive: true });
      fs.rmSync(backup, { recursive: true, force: true });
      say('还原', '已恢复原知识库');
    }
  } catch (_) {}
  try { if (svc) await svc.stop(); } catch (_) {}
  console.log(out.join('\n'));
  app.exit(0);
});
