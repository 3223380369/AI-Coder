// 模型加载与引擎切换的真实验证：真的起服务、真的问一句、真的停掉、真的查端口。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');

app.commandLine.appendSwitch('disable-gpu');
const out = [];
const say = (a, b) => out.push('【' + a + '】' + b);
const sec = (t) => Math.round(t / 1000);

function portOpen(port, cb) {
  const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); cb(true); });
  s.on('error', () => cb(false));
  s.setTimeout(800, () => { s.destroy(); cb(false); });
}

function post(port, p, body) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body);
    const req = require('http').request({
      host: '127.0.0.1', port, path: p, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      timeout: 180000,
    }, r => {
      let s = '';
      r.on('data', d => { s += d; });
      r.on('end', () => resolve({ code: r.statusCode, body: s }));
    });
    req.on('error', e => resolve({ code: 0, body: String(e.message) }));
    req.on('timeout', () => { req.destroy(); resolve({ code: 0, body: '超时' }); });
    req.write(data); req.end();
  });
}

app.whenReady().then(async () => {
  try {
    store.init(app);
    const models = require(P + 'core/models');
    const svc = new models.LlamaService('chat');
    const tmp = path.join(os.tmpdir(), 'aicoder-eng-' + Date.now());
    fs.mkdirSync(tmp, { recursive: true });

    // A 模型文件不存在
    let t0 = Date.now();
    try {
      await svc.start({ model: path.join(tmp, '没有.gguf'), ctx: 512, threads: 4, loadTimeoutSec: 20 });
      say('模型不存在', '竟然启动成功了（不对）');
    } catch (e) {
      say('模型不存在', sec(Date.now() - t0) + ' 秒内报错：' + String(e.message).slice(0, 120));
    }

    // B 坏模型文件（假 gguf）
    const bad = path.join(tmp, '假的.gguf');
    fs.writeFileSync(bad, Buffer.alloc(2 * 1024 * 1024, 7));
    t0 = Date.now();
    try {
      await svc.start({ model: bad, ctx: 512, threads: 4, loadTimeoutSec: 60 });
      say('坏模型', '竟然也启动成功了（不对）');
    } catch (e) {
      const used = sec(Date.now() - t0);
      const info = svc.info();
      await new Promise(r => portOpen(info.port, ok => { say('坏模型', used + ' 秒后报错：' + String(e.message).slice(0, 160) + '\n残留判断：服务自认存活=' + info.alive + '，端口 ' + info.port + ' 通不通=' + ok); r(); }));
    }

    // C 真模型
    const good = 'D:\\codeagent\\dl\\vl\\Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf';
    if (!fs.existsSync(good)) { say('真模型', '模型文件不在：' + good); }
    else {
      t0 = Date.now();
      const r = await svc.start({ model: good, ctx: 2048, threads: 6, batch: 256, loadTimeoutSec: 300 });
      const loadMs = Date.now() - t0;
      say('真模型加载', sec(loadMs) + ' 秒就绪；端口 ' + r.port + '，上下文 ' + r.nCtx + '；服务自认存活=' + svc.info().alive);
      const firstPort = r.port;

      // D 真的问一句
      t0 = Date.now();
      const a = await post(r.port, '/v1/chat/completions', {
        model: 'local', max_tokens: 40, temperature: 0.2,
        messages: [{ role: 'user', content: '只用一句中文回答：你是什么模型？' }],
      });
      let reply = '';
      try { reply = JSON.parse(a.body).choices[0].message.content; } catch (_) { reply = a.body.slice(0, 200); }
      say('真提问', sec(Date.now() - t0) + ' 秒；状态码 ' + a.code + '；回复：' + String(reply).replace(/\s+/g, ' ').slice(0, 160));

      // E 重复加载：应该先停旧的再起新的
      t0 = Date.now();
      const r2 = await svc.start({ model: good, ctx: 2048, threads: 6, batch: 256, loadTimeoutSec: 300 });
      await new Promise(res => portOpen(firstPort, ok => {
        say('重复加载', sec(Date.now() - t0) + ' 秒完成；新端口 ' + r2.port + '；旧端口 ' + firstPort + ' 是否已关=' + !ok);
        res();
      }));

      // F 卸载：端口必须真关
      t0 = Date.now();
      await svc.stop();
      await new Promise(res => portOpen(r2.port, ok => {
        say('卸载', sec(Date.now() - t0) + ' 秒；端口 ' + r2.port + ' 通不通=' + ok + '；服务自认存活=' + svc.info().alive);
        res();
      }));

      // G 起好之后被外部杀掉：状态要能反映真实情况
      const r3 = await svc.start({ model: good, ctx: 2048, threads: 6, loadTimeoutSec: 300 });
      const pid = svc.proc && svc.proc.pid;
      if (pid) { try { process.kill(pid); } catch (_) {} }
      await new Promise(r => setTimeout(r, 2500));
      await new Promise(res => portOpen(r3.port, ok => {
        say('外部强杀', '进程号 ' + pid + '；端口 ' + r3.port + ' 通不通=' + ok + '；服务自认存活=' + svc.info().alive + '（自认存活必须是假，否则界面会显示假的“已加载”）');
        res();
      }));
      await svc.stop();
    }

    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (e) {
    say('整体异常', String(e && e.stack || e).slice(0, 400));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
