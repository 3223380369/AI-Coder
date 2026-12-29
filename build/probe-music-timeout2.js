const fs = require('fs');
const path = require('path');
const py = 'C:/Users/Administrator/AppData/Local/Doubao/User Data/sandbox_runtime/bases/443d029cf52a32ab98529bf54f395ce1/python/python.exe';
const fakeModel = 'D:/codeagent/build/fakemodel';
fs.mkdirSync(fakeModel, { recursive: true });
fs.writeFileSync(path.join(fakeModel, 'config.json'), '{}');
const ms = require('D:/codeagent/pc/core/music-service.js');
(async () => {
  for (const sec of [3, 9]) {
    const t0 = Date.now(); let msg = '';
    try { await ms.ensureService({ musicPython: py, musicGenModelDir: fakeModel, musicGenServicePort: 0, musicGenLoadTimeoutSec: sec }); msg = '意外成功'; }
    catch (e) { msg = String(e.message || e); }
    console.log('设置=' + sec + '秒 → 实际等了 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒，提示：' + msg.slice(0, 50));
  }
})();
