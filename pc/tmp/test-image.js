const https = require('https');
const u = 'https://image.pollinations.ai/prompt/' + encodeURIComponent('a red apple on white table') + '?width=256&height=256&seed=7&nologo=true';
const t0 = Date.now();
https.get(u, res => {
  console.log('状态 ' + res.statusCode + '，类型 ' + res.headers['content-type']);
  const chunks = [];
  res.on('data', d => chunks.push(d));
  res.on('end', () => {
    const b = Buffer.concat(chunks);
    console.log('大小 ' + (b.length / 1024).toFixed(1) + ' KB，用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
    if (b.length > 1000) require('fs').writeFileSync('tmp/test-image.png', b);
  });
}).on('error', e => console.log('失败：' + e.message)).setTimeout(60000, function () { console.log('超时'); this.destroy(); });
