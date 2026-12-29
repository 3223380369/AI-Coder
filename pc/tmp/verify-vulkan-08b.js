'use strict';
const path = require('path');
const resources = require('../core/resources');
const { LlamaService, backendInfo, resetBackendCache } = require('../core/models');

(async () => {
  const pack = path.join(process.env.APPDATA, 'AICoder', 'runtime-packs', 'vulkan-b13412');
  resources.configure({ runtimeDir: pack, gpuBackend: 'vulkan' });
  resetBackendCache();
  const dev = backendInfo(true);
  console.log('设备：' + JSON.stringify(dev.devices));
  const svc = new LlamaService('chat');
  const model = 'D:\\codeagent\\dl\\Qwen3.5-0.8B-Q4_K_M.gguf';
  try {
    const info = await svc.start({
      model, ctx: 2048, gpuLayers: -1, threads: 8, batch: 0,
      settings: { gpuBackend: 'vulkan' }, loadTimeoutSec: 180,
    });
    console.log('已加载：端口 ' + info.port + '，上下文 ' + info.nCtx);
    const body = JSON.stringify({ model: 'local', messages: [{ role: 'user', content: '只回复四个字：图形加速可用' }], max_tokens: 64, temperature: 0, stream: false, chat_template_kwargs: { enable_thinking: false } });
    const r = await fetch('http://127.0.0.1:' + info.port + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const j = await r.json();
    console.log('接口状态：' + r.status);
    console.log('原始消息：' + JSON.stringify(j && j.choices && j.choices[0] && j.choices[0].message));
    console.log('用量：' + JSON.stringify(j && j.usage));
    const fs = require('fs');
    const lines = fs.readFileSync(svc.logFile, 'utf8').split(/\r?\n/).filter(x => /vulkan|offload|ngl|buffer size|graph/i.test(x));
    console.log('显存日志：' + lines.slice(-12).join(' | '));
  } catch (e) {
    console.error('失败：' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  } finally {
    await svc.stop();
  }
})();
