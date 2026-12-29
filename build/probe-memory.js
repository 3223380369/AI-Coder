// 记忆持久化验证：一个进程写、另一个进程读，证明关掉程序再开还在
const app = require('electron').app;
const fs = require('fs');
const P = 'D:/codeagent/pc/';
const pm = require(P + 'core/project-memory');
app.commandLine.appendSwitch('disable-gpu');

const mode = String(process.argv[process.argv.length - 1] || '');
const WS = 'D:\\codeagent\\smoke-mem';
const DIR = 'D:\\codeagent\\smoke-mem\\mem';
const settings = { projectMemoryDir: DIR };

app.whenReady().then(async () => {
  const out = [];
  const say = (a, b) => out.push('【' + a + '】' + b);
  try {
    if (mode === 'write') {
      fs.rmSync(WS, { recursive: true, force: true });
      fs.mkdirSync(WS, { recursive: true });
      const a = pm.remember(WS, settings, 'convention', '这个项目统一用中文注释');
      const b = pm.remember(WS, settings, 'goal', '做出一个能离线跑的全功能助手');
      const c = pm.remember(WS, settings, 'fact', '主模型放在 D 盘的模型目录里');
      say('写入', [a.ok, b.ok, c.ok].join('/') + '；文件：' + (a.file || ''));
      const dup = pm.remember(WS, settings, 'convention', '这个项目统一用中文注释');
      const list = pm.list(WS, settings);
      say('重复写同一条', '条数仍为 ' + list.count + ' 条（' + (dup.ok ? '按覆盖处理' : '失败') + '）');
      const u = pm.learnFromUser(WS, settings, '记住，这个项目一律用中文回答，不要夹英文');
      say('从用户话里自动认约定', '保存 ' + (u.saved || 0) + ' 条');
      const u2 = pm.learnFromUser(WS, settings, '今天中午吃什么');
      say('闲聊不该被记', '保存 ' + (u2.saved || 0) + ' 条（应为 0）');
      const t = pm.learnFromTool(WS, settings, 'write_file', { path: '源码\\主程序.js' }, { ok: true });
      say('工具顺手记文件', t.ok ? '已记' : '未记');
      say('注入给模型的段落前 200 字', pm.block(WS, settings).replace(/\s+/g, ' ').slice(0, 200));
    } else {
      const list = pm.list(WS, settings);
      say('新进程读回', '共 ' + list.count + ' 条，更新于 ' + (list.updatedAt || '未知'));
      for (const it of list.items) say(' - ' + (pm.KINDS[it.kind] || it.kind), String(it.text || ''));
      const blk = pm.block(WS, settings);
      say('新进程注入段落', blk ? '有，' + blk.length + ' 字' : '（空）');
      const f = pm.forget(WS, settings, 'fact', '主模型放在 D 盘的模型目录里');
      say('删掉一条', f.ok ? '成功，剩 ' + pm.list(WS, settings).count + ' 条' : '失败');
      fs.rmSync(WS, { recursive: true, force: true });
      say('清理', '临时工作区与记忆目录已删除');
    }
  } catch (e) {
    say('出错', String(e && e.stack || e).slice(0, 400));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
