const https = require('https');
const urls = [
 'https://github.com/3223380369/AI-Coder/releases/download/v0.3.91/AI-Coder-container-0.3.91.zip',
 'https://github.com/3223380369/AI-Coder/releases/download/v0.3.91/AI-Coder-runtime-0.3.91.zip'];
function head(u, n) {
  return new Promise((resolve) => {
    if (n > 6) return resolve('重定向过多');
    const req = https.request(u, { method: 'GET', headers: { Range: 'bytes=0-1023', 'User-Agent': 'aicoder' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(head(res.headers.location, n + 1));
      }
      let got = 0;
      res.on('data', d => { got += d.length; });
      res.on('end', () => resolve('状态 ' + res.statusCode + '，拿到 ' + got + ' 字节，总大小 ' + (res.headers['content-range'] || res.headers['content-length'] || '未知')));
      res.on('error', e => resolve('读取出错 ' + e.message));
    });
    req.on('error', e => resolve('连接出错 ' + e.message));
    req.setTimeout(45000, () => { req.destroy(new Error('超时')); });
    req.end();
  });
}
(async () => {
  for (const u of urls) console.log(u.split('/').pop() + ' → ' + await head(u, 0));
})();
