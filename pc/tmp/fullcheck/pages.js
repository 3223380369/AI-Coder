const http = require('http');
function get(path) {
  return new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port: 9222, path }, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}
(async () => {
  const list = JSON.parse(await get('/json/list'));
  for (const t of list) console.log(t.type + ' | ' + (t.title || '').slice(0, 40) + ' | ' + t.url.slice(0, 110));
})();
