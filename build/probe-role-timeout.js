// 专用模型角色：加载超时与请求超时是否真按设置生效（拿翻译角色真跑）
const aux = require('D:/codeagent/pc/core/auxmodel.js');
const base = {
  translateModel: 'D:/codeagent/dl/translate/Qwen3.5-4B.Q8_0.gguf',
  translatePort: 18161, translateCtx: 4096, gpuLayers: 0, threads: 6, batch: 256,
  modelStopTimeoutSec: 5,
};

(async () => {
  // 一、加载超时设 2 秒：模型肯定装不完，应该在 2 秒出头报超时
  const t0 = Date.now();
  try {
    await aux.ensure(Object.assign({}, base, { translateLoadTimeoutSec: 2 }), 'translate');
    console.log('加载超时：竟然装成功了（不符合预期）');
  } catch (e) {
    console.log('加载超时 2 秒 → ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒后报：' + String(e.message).slice(0, 60));
  }
  await aux.stop('translate');

  // 二、正常加载后，请求超时设 6 秒，让它写长文，应该在 6 秒左右中断
  const t1 = Date.now();
  try {
    const r = await aux.chat('translate', [{ type: 'text', text: '请把下面这段话翻译成英文，并额外写两千字赏析：今天天气很好。' }],
      Object.assign({}, base, { translateLoadTimeoutSec: 300, translateTimeoutSec: 6 }),
      { maxTokens: 2000, temperature: 0 });
    console.log('请求超时 6 秒 → ' + ((Date.now() - t1) / 1000).toFixed(1) + ' 秒返回了内容，长度 ' + r.length);
  } catch (e) {
    console.log('请求超时 6 秒 → ' + ((Date.now() - t1) / 1000).toFixed(1) + ' 秒后报：' + String(e.message).slice(0, 60));
  }
  await aux.stop('translate');
  process.exit(0);
})();
