// 嵌入请求到底多慢：同一段文本连发三次，看首包和稳定后的耗时
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');
app.commandLine.appendSwitch('disable-gpu');
const out = [];
const say = (a, b) => out.push('【' + a + '】' + b);

async function timeOne(base, text, tag) {
  const t0 = Date.now();
  try {
    const r = await fetch(base + '/v1/embeddings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'local', input: [text] }),
    });
    const j = await r.json();
    const dim = j && j.data && j.data[0] ? j.data[0].embedding.length : 0;
    say(tag, Math.round(Date.now() - t0) + ' 毫秒，维度 ' + dim);
  } catch (e) { say(tag, '失败：' + String(e && e.message || e)); }
}

app.whenReady().then(async () => {
  let svc = null;
  try {
    store.init(app);
    const models = require(P + 'core/models');
    svc = new models.LlamaService('embed');
    const r = await svc.start({ model: 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf', ctx: 2048, threads: 6, batch: 512, kind: 'embed', loadTimeoutSec: 180 });
    say('服务', '端口 ' + r.port);
    const short = '出差住酒店一晚上最多报多少';
    await timeOne(r.base, short, '第一次（短句）');
    await timeOne(r.base, short, '第二次（短句）');
    const long = '公司差旅报销规定：\n一、市内交通凭票报销，单次不超过八十元。\n二、高铁二等座可报销，一等座需部门经理审批。\n三、住宿标准每晚上限四百元，超标部分自理。\n';
    await timeOne(r.base, long, '第一次（长段）');
    await timeOne(r.base, long, '第二次（长段）');
  } catch (e) {
    say('出错', String(e && e.message || e));
  }
  try { if (svc) await svc.stop(); } catch (_) {}
  console.log(out.join('\n'));
  app.exit(0);
});
