// 验证“服务启动超时”这项设置真的控制等待时长
const fs = require('fs');
const path = require('path');
const P = 'D:/codeagent/pc/core/music-service.js';

const fakePy = 'D:/codeagent/build/fakepy.bat';
fs.writeFileSync(fakePy, '@echo off\r\necho Python 3.11.0\r\n', 'utf8');
const fakeModel = 'D:/codeagent/build/fakemodel';
fs.mkdirSync(fakeModel, { recursive: true });
fs.writeFileSync(path.join(fakeModel, 'config.json'), '{}');

const ms = require(P);

(async () => {
  for (const sec of [3, 9]) {
    const t0 = Date.now();
    let msg = '';
    try {
      await ms.ensureService({ musicPython: fakePy, musicGenModelDir: fakeModel, musicGenServicePort: 0, musicGenLoadTimeoutSec: sec });
      msg = '意外成功';
    } catch (e) {
      msg = String(e.message || e);
    }
    console.log('设置=' + sec + '秒 → 实际等了 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒，提示：' + msg.slice(0, 40));
  }
})();
