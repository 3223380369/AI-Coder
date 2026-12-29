// 量一量“跑题问题”到底拿到多少相似度，用来定门槛，而不是拍脑袋。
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
  try {
    store.init(app);
    const kb = require(P + 'core/kb');
    const dir = kb.kbDir();
    say('知识库目录', dir);
    const docs = kb.loadDocs();
    say('现有资料', docs.map(d => d.title + '（' + d.chars + '字）').join('、'));
    const models = require(P + 'core/models');
    svc = new models.LlamaService('embed');
    const r = await svc.start({ model: 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf', ctx: 2048, threads: 6, batch: 512, kind: 'embed', loadTimeoutSec: 180 });
    say('嵌入服务', '端口 ' + r.port);
    const qs = ['火星殖民基地的氧气配额', '出差住酒店一晚上最多报多少', '蓝鲸火箭是什么'];
    for (const q of qs) {
      const hs = await kb.search(q, svc.base, 20, 0.999, 0.01);
      say('查询「' + q + '」', hs.length ? hs.map(h => h.doc.title + ' 向量相似度 ' + h.cos.toFixed(3) + ' 关键词分 ' + h.kw.toFixed(2)).join(' ｜ ') : '一条都没算出来');
    }
  } catch (e) {
    say('异常', String(e && e.stack || e).slice(0, 400));
  }
  try { if (svc) await svc.stop(); } catch (_) {}
  console.log(out.join('\n'));
  app.exit(0);
});
