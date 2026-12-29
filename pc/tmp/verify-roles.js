'use strict';
// 真实验证两个专用角色：代码子模型（18087）与嵌入模型（随机端口）。
// 全程打印真实端口、真实回复、真实向量维度，最后把服务停掉，不留常驻进程。
const fs = require('fs');
const path = require('path');
const http = require('http');

const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const auxModel = require('../core/auxmodel');
const { LlamaService } = require('../core/models');

function postJson(url, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const payload = JSON.stringify(body);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
    }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', c => { buf += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); } catch (_) { resolve({ raw: buf.slice(0, 500) }); }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs || 120000, () => { req.destroy(new Error('请求超时')); });
    req.write(payload);
    req.end();
  });
}

(async () => {
  const out = {};

  // 一、代码子模型
  const t1 = Date.now();
  const coder = await auxModel.ensure(settings, 'coder');
  out.coder = {
    model: settings.coderModel,
    base: coder.base,
    loadMs: Date.now() - t1,
  };
  const reply = await auxModel.chat('coder', [{ type: 'text', text: '只输出两个字：收到' }], settings, { maxTokens: 24, temperature: 0 });
  out.coder.reply = String(reply).slice(0, 40);
  await auxModel.stop('coder');
  out.coder.stopped = true;

  // 二、嵌入模型
  const es = new LlamaService('embed');
  const t2 = Date.now();
  await es.start({
    model: settings.embeddingModel,
    ctx: 1024,
    gpuLayers: settings.gpuLayers,
    threads: settings.threads,
    batch: 512,
    port: 0,
    kind: 'embed',
    loadTimeoutSec: settings.modelLoadTimeoutSec,
    stopTimeoutSec: 5,
  });
  out.embed = { model: settings.embeddingModel, base: es.base, loadMs: Date.now() - t2 };
  const r = await postJson(es.base + '/v1/embeddings', { model: 'local', input: ['贪吃蛇小游戏', '贪吃蛇大作战'] }, 120000);
  const vecs = (r && r.data) || [];
  out.embed.count = vecs.length;
  out.embed.dims = vecs.map(v => (v.embedding || []).length);
  out.embed.first4 = (vecs[0] && (vecs[0].embedding || []).slice(0, 4)) || [];
  await es.stop();
  out.embed.stopped = true;

  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
})().catch(e => {
  console.log(JSON.stringify({ fatal: String((e && e.message) || e) }, null, 2));
  process.exit(1);
});
