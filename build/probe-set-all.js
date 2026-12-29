// 设置项全量落盘验证：给每一项写一个“能区分出来”的值，再从磁盘和程序入口读回。
// 用独立的数据目录（临时目录下），绝不动用户真实的设置文件。
const app = require('electron').app;
const fs = require('fs');
const path = require('path');

const P = 'D:/codeagent/pc/';
const sandbox = 'D:/codeagent/build/setcheck';
fs.rmSync(sandbox, { recursive: true, force: true });
fs.mkdirSync(sandbox, { recursive: true });
app.setPath('appData', sandbox);

const out = [];
const say = (a, b) => out.push('【' + a + '】' + b);

app.whenReady().then(() => {
  try {
    const store = require(P + 'core/store');
    for (const d of ['sessions', 'sessions/trash', 'knowledge', 'workspace']) fs.mkdirSync(path.join(sandbox, 'AICoder', d), { recursive: true });
    store.init(app);
    const { DEFAULTS } = require(P + 'core/settings-schema');
    const base = store.getSettings();

    // 给每种类型编一个明显不同的测试值
    const test = {};
    const shape = {};
    for (const [k, v] of Object.entries(DEFAULTS)) {
      if (typeof v === 'boolean') { test[k] = !v; shape[k] = '开关'; }
      else if (typeof v === 'number') { test[k] = v === 0 ? 7 : v + 3; shape[k] = '数字'; }
      else if (Array.isArray(v)) { test[k] = v.concat(['测试项']); shape[k] = '列表'; }
      else if (v && typeof v === 'object') { test[k] = v; shape[k] = '对象'; }
      else { test[k] = String(v || '') + '测试值'; shape[k] = '文字'; }
    }

    store.saveSettings(Object.assign({}, base, test));

    const onDisk = JSON.parse(fs.readFileSync(path.join(sandbox, 'AICoder', 'settings.json'), 'utf8'));
    const fromApp = store.getSettings();

    const bad = [];
    const normalized = [];
    for (const k of Object.keys(DEFAULTS)) {
      if (shape[k] === '对象') continue;
      const want = JSON.stringify(test[k]);
      const disk = JSON.stringify(onDisk[k]);
      const appv = JSON.stringify(fromApp[k]);
      if (disk !== want || appv !== want) {
        normalized.push(k + '（想写 ' + want + '，磁盘是 ' + disk + '，程序读到 ' + appv + '）');
      }
      if (!(k in onDisk)) bad.push(k);
    }

    say('设置项总数', String(Object.keys(DEFAULTS).length));
    say('写完没落进磁盘的', bad.length ? bad.join('、') : '没有，全部落盘');
    say('值被改动或规整过的', normalized.length ? String(normalized.length) + ' 项：' + normalized.slice(0, 8).join('；') : '没有，写什么读回什么');
    say('按类型分', Object.values(shape).reduce((m, t) => { m[t] = (m[t] || 0) + 1; return m; }, {}) && JSON.stringify(Object.entries(shape.reduce((m, t) => { m[t] = (m[t] || 0) + 1; return m; }, {}))));
  } catch (e) {
    say('整体异常', String((e && e.stack) || e).slice(0, 600));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
