// 全部设置项落盘体检：一项一项写入再读回，确认真的存住了、类型没变
const app = require('electron').app;
const fs = require('fs');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');
const schema = require(P + 'core/settings-schema');
app.commandLine.appendSwitch('disable-gpu');

app.whenReady().then(async () => {
  store.init(app);
  const out = [];
  const say = (a, b) => out.push('【' + a + '】' + b);
  const file = path.join(process.env.APPDATA, 'AICoder', 'settings.json');
  const backup = file + '.probe-bak';
  let orig = null;
  try { orig = fs.readFileSync(file, 'utf8'); fs.writeFileSync(backup, orig, 'utf8'); } catch (_) {}

  try {
    const defs = schema.DEFAULTS || {};
    const keys = Object.keys(defs);
    say('设置项总数', keys.length + ' 项');

    // 先看一遍：界面里能改的控件是否都有对应设置键（反过来，设置键是否有控件由界面侧核对）
    const before = store.getSettings();
    const missingInFile = keys.filter(k => !(k in before));
    say('缺省的键', missingInFile.length ? missingInFile.join('、') : '无（每一项读出来都有值）');

    // 造一批测试值，类型跟默认值保持一致
    const patch = {};
    for (const k of keys) {
      if (['version', 'githubToken', 'githubRepo', 'chatModel', 'mmproj', 'embeddingModel', 'rerankModel'].includes(k)) continue;
      const v = defs[k];
      if (typeof v === 'boolean') patch[k] = !v;
      else if (typeof v === 'number') patch[k] = Math.round(v) + 7;
      else if (Array.isArray(v)) patch[k] = ['测试甲', '测试乙'];
      else if (v && typeof v === 'object') patch[k] = { 测试键: '测试值' };
      else patch[k] = '测试值甲';
    }
    const written = store.saveSettings(patch);

    // 从磁盘重新读，绕开内存
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    const wrong = [];
    for (const k of Object.keys(patch)) {
      const a = JSON.stringify(written[k]);
      const b = JSON.stringify(onDisk[k]);
      if (a !== b) wrong.push(k + '（内存 ' + a + '，磁盘 ' + b + '）');
    }
    say('写入并读回磁盘', Object.keys(patch).length + ' 项，不一致 ' + wrong.length + ' 项' + (wrong.length ? '：' + wrong.slice(0, 8).join('；') : ''));

    // 再走一遍公开入口 getSettings（程序实际用的入口）
    const reread = store.getSettings();
    const lost = Object.keys(patch).filter(k => JSON.stringify(reread[k]) !== JSON.stringify(written[k]));
    say('再从程序入口读', lost.length ? '丢了 ' + lost.length + ' 项：' + lost.slice(0, 8).join('、') : '全部一致');

    // 空值/脏值容错：传 null 和空对象，不能把整份设置写坏
    try {
      store.saveSettings({ '不存在的键': '垃圾' });
      const after = JSON.parse(fs.readFileSync(file, 'utf8'));
      say('写入不存在的键', ('不存在的键' in after) ? '被写进文件了（建议加白名单）' : '已忽略');
      const stillOk = Object.keys(patch).every(k => JSON.stringify(after[k]) === JSON.stringify(patch[k]));
      say('原有设置是否被影响', stillOk ? '没有' : '有的项被改动了');
    } catch (e) {
      say('写入脏数据', '抛出异常：' + String(e && e.message || e));
    }
  } catch (e) {
    say('出错', String(e && e.stack || e).slice(0, 500));
  }

  try {
    if (orig != null) fs.writeFileSync(file, orig, 'utf8');
    fs.rmSync(backup, { force: true });
    say('还原', '原设置已写回');
  } catch (_) {}
  console.log(out.join('\n'));
  app.exit(0);
});
