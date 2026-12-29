// 诊断：嵌入接口到底通不通，哪个路径能用
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');
app.commandLine.appendSwitch('disable-gpu');
const out = [];
const say = (a, b) => out.push('【' + a + '】' + b);

async function tryPost(url) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'local', input: ['你好世界'] }),
    });
    const t = await r.text();
    return '状态 ' + r.status + '，返回前 160 字：' + t.replace(/\s+/g, ' ').slice(0, 160);
  } catch (e) {
    return '请求失败：' + String(e && e.message || e);
  }
}

app.whenReady().then(async () => {
  let svc = null;
  try {
    store.init(app);
    const models = require(P + 'core/models');
    svc = new models.LlamaService('embed');
    const r = await svc.start({ model: 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf', ctx: 2048, threads: 4, batch: 512, kind: 'embed', loadTimeoutSec: 180 });
    say('服务', '端口 ' + r.port);
    say('/v1/embeddings', await tryPost('http://127.0.0.1:' + r.port + '/v1/embeddings'));
    say('/embeddings', await tryPost('http://127.0.0.1:' + r.port + '/embeddings'));
  } catch (e) {
    say('出错', String(e && e.message || e));
  }
  try { if (svc) await svc.stop(); } catch (_) {}
  console.log(out.join('\n'));
  app.exit(0);
});

