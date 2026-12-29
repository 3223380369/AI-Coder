// 验证工具层：智能体调用「知识库检索」时，走的是嵌入服务地址而不是聊天地址
const app = require('electron').app;
const fs = require('fs');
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
    const toolbox = require(P + 'core/toolbox');
    const s = store.getSettings();
    say('设置里的嵌入模型', String(s.embeddingModel || '（空）') + '；自动启动开关 ' + String(s.embedAutoStart));

    kbDir = kb.kbDir();
    backup = kbDir + '.probe-bak-' + Date.now();
    if (fs.existsSync(kbDir)) fs.cpSync(kbDir, backup, { recursive: true });
    else fs.mkdirSync(kbDir, { recursive: true });
    kb.clearAll();

    const models = require(P + 'core/models');
    svc = new models.LlamaService('embed');
    const r = await svc.start({ model: s.embeddingModel || 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf', ctx: 2048, threads: 6, batch: 512, kind: 'embed', loadTimeoutSec: 180 });
    say('嵌入服务', '端口 ' + r.port);

    await kb.addDoc({ title: '差旅报销规定', text: '公司差旅报销规定：\n一、市内交通凭票报销，单次不超过八十元。\n二、高铁二等座可报销，一等座需部门经理审批。\n三、住宿标准每晚上限四百元，超标部分自理。\n', base: svc.base });
    await kb.addDoc({ title: '橘猫喂养', text: '橘猫喂养要点：幼猫每天喂四次，成年猫每天喂两次，每次约六十克猫粮，饮水要常备。\n', base: svc.base });
    say('入库', '两篇资料已加入');

    // 故意把聊天地址指到一个不存在的端口：如果工具还在用聊天地址，就一定失败。
    const fakeChatBase = 'http://127.0.0.1:1';
    const ctx = {
      workspace: 'D:\\codeagent\\smoke',
      settings: s,
      base: fakeChatBase,
      getEmbedBase: async () => svc.base,
    };
    for (const q of ['出差住酒店一晚上最多报多少', '猫一天喂几次', '火星殖民基地氧气配额']) {
      const t0 = Date.now();
      const res = await toolbox.run('kb_search', { query: q }, ctx);
      const txt = String((res && res.output) || '').replace(/\s+/g, ' ');
      say('工具检索「' + q + '」', (res && res.ok ? '成功' : '失败') + '，' + Math.round((Date.now() - t0) / 1000) + ' 秒，前 120 字：' + txt.slice(0, 120));
    }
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
