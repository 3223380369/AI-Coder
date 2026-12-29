// 真实运行期“谁被读了”探针：把设置读取包一层记录，然后照常启动整个程序。
// 用法：electron.exe build\probe-readlog.js，然后正常操作，它会记录每个设置项被读的次数。
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

const P = 'D:/codeagent/pc/';
const LOG = 'D:/codeagent/build/readlog.json';

app.commandLine.appendSwitch('remote-debugging-port', '9225');

const store = require(P + 'core/store');
const orig = store.getSettings;
const counts = {};
store.getSettings = function () {
  const s = orig.apply(this, arguments);
  return new Proxy(s, {
    get(t, k) {
      if (typeof k === 'string' && k in t) counts[k] = (counts[k] || 0) + 1;
      return t[k];
    },
  });
};
setInterval(() => {
  try { fs.writeFileSync(LOG, JSON.stringify({ at: Date.now(), counts }, null, 0)); } catch (_) {}
}, 1500);

require(P + 'main.js');
