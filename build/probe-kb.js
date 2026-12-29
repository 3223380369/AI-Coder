// 知识库与记忆的真实验证：真的存、真的检索、真的删、真的重启还在。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');

app.commandLine.appendSwitch('disable-gpu');
const out = [];
const say = (a, b) => out.push('【' + a + '】' + b);
const sec = (t) => Math.round(t / 1000);

app.whenReady().then(async () => {
  try {
    store.init(app);
    const settings = store.getSettings();
    const ws = path.join(os.tmpdir(), 'aicoder-kb-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    const ctx = { workspace: ws, settings };
    const kb = (n) => require(P + 'tools/' + n);

    // 准备两段内容完全不同的资料
    fs.writeFileSync(path.join(ws, '政策.txt'), '公司差旅报销规定：\n一、市内交通凭票报销，单次不超过八十元。\n二、高铁二等座可报销，一等座需部门经理审批。\n三、住宿标准每晚上限四百元，超标部分自理。\n', 'utf8');
    fs.writeFileSync(path.join(ws, '养猫.txt'), '橘猫的喂养要点：\n一、每天喂两次，早晚各一次，成年猫每次约六十克。\n二、每周梳毛三次，换毛季每天梳一次。\n三、饮水要每天更换，猫砂盆每天清理。\n', 'utf8');

    // 1 入库
    let t0 = Date.now();
    let r = await kb('kb_add').run({ path: '政策.txt', title: '差旅报销规定' }, ctx);
    say('入库第一条', 'ok=' + r.ok + ' ' + sec(Date.now() - t0) + ' 秒；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 160));
    t0 = Date.now();
    r = await kb('kb_add').run({ path: '养猫.txt', title: '橘猫喂养' }, ctx);
    say('入库第二条', 'ok=' + r.ok + ' ' + sec(Date.now() - t0) + ' 秒；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 160));

    // 2 列表
    r = await kb('kb_list').run({ top_n: 10 }, ctx);
    say('列清单', String(r.output || '').replace(/\s+/g, ' ').slice(0, 300));

    // 3 检索：问住宿标准，应该命中政策，不该命中养猫
    t0 = Date.now();
    r = await kb('kb_search').run({ query: '出差住酒店一晚上最多报多少', top_n: 3 }, ctx);
    const hit1 = String(r.output || '');
    say('检索报销', sec(Date.now() - t0) + ' 秒；' + hit1.replace(/\s+/g, ' ').slice(0, 260));

    // 4 检索：问喂猫，应该命中养猫
    r = await kb('kb_search').run({ query: '猫一天喂几次', top_n: 3 }, ctx);
    const hit2 = String(r.output || '');
    say('检索喂猫', hit2.replace(/\s+/g, ' ').slice(0, 260));

    // 5 检索一条根本不存在的内容
    r = await kb('kb_search').run({ query: '火星殖民基地的氧气配额', top_n: 3 }, ctx);
    say('检索不存在', 'ok=' + r.ok + '；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 200));

    // 6 记忆写入与读回
    t0 = Date.now();
    r = await kb('memory_note').run({ text: '用户要求所有测试用中文大白话，不要英文和代码。', kind: 'preference' }, ctx);
    say('写记忆', 'ok=' + r.ok + ' ' + sec(Date.now() - t0) + ' 秒；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 120));
    r = await kb('memory_list').run({}, ctx);
    const mem = String(r.output || '');
    say('读记忆', mem.includes('中文大白话') ? '读回来了，内容对得上' : '没读到刚写的那条：' + mem.slice(0, 200));

    // 7 重复写同一条，看会不会堆一堆重复
    await kb('memory_note').run({ text: '用户要求所有测试用中文大白话，不要英文和代码。', kind: 'preference' }, ctx);
    r = await kb('memory_list').run({}, ctx);
    const count = (String(r.output || '').match(/中文大白话/g) || []).length;
    say('重复写', '同一句话写两次后，清单里出现 ' + count + ' 次');

    // 8 删除知识库条目
    r = await kb('kb_remove').run({ title: '橘猫喂养' }, ctx);
    say('删除条目', 'ok=' + r.ok + '；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 160));
    r = await kb('kb_search').run({ query: '猫一天喂几次', top_n: 3 }, ctx);
    const after = String(r.output || '');
    say('删后再检索', after.replace(/\s+/g, ' ').slice(0, 200));

    // 9 删不存在的东西
    r = await kb('kb_remove').run({ title: '根本没有这个标题' }, ctx);
    say('删不存在', 'ok=' + r.ok + '；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 140));

    // 10 空文件入库
    fs.writeFileSync(path.join(ws, '空的.txt'), '', 'utf8');
    r = await kb('kb_add').run({ path: '空的.txt', title: '空文件' }, ctx);
    say('空文件入库', 'ok=' + r.ok + '；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 140));

    // 11 文件不存在入库
    r = await kb('kb_add').run({ path: '没有这个文件.txt', title: '不存在' }, ctx);
    say('文件不存在入库', 'ok=' + r.ok + '；' + String(r.output || '').replace(/\s+/g, ' ').slice(0, 140));

    // 12 落盘位置：看看知识库和记忆到底存在哪些文件
    const dirs = store.dirs ? store.dirs() : {};
    say('数据目录', JSON.stringify(dirs).slice(0, 300));

    fs.rmSync(ws, { recursive: true, force: true });
  } catch (e) {
    say('整体异常', String(e && e.stack || e).slice(0, 400));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
