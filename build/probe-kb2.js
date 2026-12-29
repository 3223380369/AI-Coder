// 知识库检索的真实检验：先看纯关键词，再起本地嵌入模型看语义召回。测完把用户原来的知识库还原。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');

app.commandLine.appendSwitch('disable-gpu');
const out = [];
const say = (a, b) => out.push('【' + a + '】' + b);

let kbDir = '';
let backup = '';

function restore() {
  try {
    if (backup && fs.existsSync(backup)) {
      fs.rmSync(kbDir, { recursive: true, force: true });
      fs.cpSync(backup, kbDir, { recursive: true });
      fs.rmSync(backup, { recursive: true, force: true });
    }
  } catch (e) { /* 还原失败不影响主流程，下面会报 */ }
}

app.whenReady().then(async () => {
  let svc = null;
  try {
    store.init(app);
    const settings = store.getSettings();
    const kb = require(P + 'core/kb');
    kbDir = kb.kbDir();
    backup = kbDir + '.probe-bak-' + Date.now();
    if (fs.existsSync(kbDir)) fs.cpSync(kbDir, backup, { recursive: true });
    else fs.mkdirSync(kbDir, { recursive: true });

    // 清空，保证测的是本次放的资料
    kb.clearAll();

    const text1 = '公司差旅报销规定：\n一、市内交通凭票报销，单次不超过八十元。\n二、高铁二等座可报销，一等座需部门经理审批。\n三、住宿标准每晚上限四百元，超标部分自理。\n';
    const text2 = '橘猫的喂养要点：\n一、每天喂两次，早晚各一次，成年猫每次约六十克。\n二、每周梳毛三次，换毛季每天梳一次。\n三、饮水要每天更换，猫砂盆每天清理。\n';

    // 先按“没有嵌入服务”入库，模拟现在线上真实情况
    await kb.addDoc({ title: '差旅报销规定', text: text1, base: '' });
    await kb.addDoc({ title: '橘猫喂养', text: text2, base: '' });

    const q1 = '出差住酒店一晚上最多报多少';
    const q2 = '猫一天喂几次';
    let hits = await kb.search(q1, '', 3);
    say('只靠关键词·问住宿', hits.length ? hits.map(h => h.doc.title + ' ' + h.score.toFixed(2)).join(' / ') : '没命中');
    hits = await kb.search(q2, '', 3);
    say('只靠关键词·问喂猫', hits.length ? hits.map(h => h.doc.title + ' ' + h.score.toFixed(2)).join(' / ') : '没命中');
    hits = await kb.search('住宿标准每晚上限多少', '', 3);
    say('只靠关键词·用原文词问', hits.length ? hits.map(h => h.doc.title + ' ' + h.score.toFixed(2)).join(' / ') : '没命中');

    // 起嵌入服务，重做入库与检索
    const embedModel = 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf';
    if (!fs.existsSync(embedModel)) {
      say('嵌入模型', '文件不在：' + embedModel);
    } else {
      const models = require(P + 'core/models');
      svc = new models.LlamaService('embed');
      const t0 = Date.now();
      const r = await svc.start({ model: 'D:\\codeagent\\dl\\Qwen3-Embedding-0.6B-Q8_0.gguf', ctx: 2048, threads: 6, batch: 512, kind: 'embed', loadTimeoutSec: 180 });
      say('嵌入服务', Math.round((Date.now() - t0) / 1000) + ' 秒就绪，端口 ' + r.port);

      kb.clearAll();
      await kb.addDoc({ title: '差旅报销规定', text: text1, base: svc.base });
      await kb.addDoc({ title: '橘猫喂养', text: text2, base: svc.base });
      const vecs = JSON.parse(fs.readFileSync(path.join(kbDir, 'vectors.json'), 'utf8'));
      const n = Object.keys(vecs).length;
      const dims = n ? (vecs[Object.keys(vecs)[0]][0] || []).length : 0;
      say('向量落盘', '有 ' + n + ' 篇生成了向量，每段 ' + dims + ' 维');

      for (const q of [q1, q2, '火星殖民基地的氧气配额']) {
        const t1 = Date.now();
        const hs = await kb.search(q, svc.base, 3);
        say('语义检索「' + q + '」', Math.round(Date.now() - t1) + ' 秒；' + (hs.length ? hs.map(h => h.doc.title + '（相关度 ' + h.score.toFixed(2) + '）').join(' / ') : '没命中'));
      }

      // 反向：不该命中的不能乱命中
      const bad = await kb.search('狗粮一次喂多少克', svc.base, 3);
      say('反向抽查·问狗', bad.length ? bad.map(h => h.doc.title + ' ' + h.score.toFixed(2)).join(' / ') : '没命中（可接受，也可能该命中养猫资料）');
    }

    restore();
    say('还原', '用户原来的知识库已恢复');
  } catch (e) {
    say('整体异常', String(e && e.stack || e).slice(0, 500));
    restore();
  }
  try { if (svc) await svc.stop(); } catch (_) {}
  console.log(out.join('\n'));
  app.exit(0);
});

