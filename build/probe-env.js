// 首次体检真跑：按快速模式查一遍随程序的运行时，看真实结果
const app = require('electron').app;
const fs = require('fs');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');
const envCheck = require(P + 'core/env-check');
app.commandLine.appendSwitch('disable-gpu');

app.whenReady().then(async () => {
  const out = [];
  const say = (a, b) => out.push('【' + a + '】' + b);
  try {
    store.init(app);
    const s = store.getSettings();
    say('已体检过', Number(s.envCheckedAt) > 0 ? new Date(Number(s.envCheckedAt)).toLocaleString('zh-CN') : '还没（所以下次启动会自动查一遍）');
    const r = await envCheck.check(s, { fast: true });
    say('结论', r.ok ? '全部到位' : '有缺件');
    for (const it of r.items) {
      const mark = it.ok === true ? '✓' : (it.ok === false ? '×' : '·');
      say(mark + ' ' + it.name, it.ok === false ? ('缺：' + it.how) : String(it.detail || '').slice(0, 60));
    }
    say('缺件名单', r.missing.length ? r.missing.join('、') : '无');
    say('必须补的', (r.blocking || []).length ? r.blocking.join('、') : '无');
    // 文件落盘确认：设置里能存住这两个新键
    store.saveSettings({ envCheckedAt: Date.now(), envMissing: r.missing });
    const back = store.getSettings();
    say('写回设置', '时间=' + (Number(back.envCheckedAt) > 0 ? '已写' : '没写') + '，缺件=' + JSON.stringify(back.envMissing));
    // 还原成未体检状态，方便下次启动真跑一次自动体检
    store.saveSettings({ envCheckedAt: 0, envMissing: [] });
    say('还原', '已清掉体检记录，下次启动会真的自动跑一遍');
  } catch (e) {
    say('出错', String(e && e.stack || e).slice(0, 400));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
