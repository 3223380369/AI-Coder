'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const download = require('../core/model-download');

const ROOT = path.join(__dirname, '..', 'tmp', 'unit-download-integrity');
const BODY = Buffer.from(('AI码匠下载完整性测试-' + '0123456789abcdef'.repeat(1024)).repeat(4));
const HASH = crypto.createHash('sha256').update(BODY).digest('hex');

function serve(handler) {
  return new Promise(resolve => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}
function base(s) { return 'http://127.0.0.1:' + s.address().port; }

function readRange(req, body) {
  const h = String(req.headers.range || '');
  const m = /^bytes=(\d+)-(\d*)$/.exec(h);
  if (!m) return { start: 0, end: body.length - 1, code: 200, chunk: body };
  const start = Number(m[1]);
  const end = m[2] ? Math.min(body.length - 1, Number(m[2])) : body.length - 1;
  return { start, end, code: 206, chunk: body.subarray(start, end + 1) };
}

(async () => {
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.mkdirSync(ROOT, { recursive: true });

  const server = await serve((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/wrong') {
      const wrong = Buffer.from(BODY);
      wrong[0] ^= 0xff;
      res.writeHead(200, { 'Content-Length': wrong.length });
      return res.end(wrong);
    }
    if (u.pathname === '/short') {
      res.writeHead(200, { 'Content-Length': BODY.length });
      res.write(BODY.subarray(0, Math.floor(BODY.length * 0.97)));
      return setTimeout(() => res.destroy(), 20);
    }
    if (u.pathname === '/no-range') {
      res.writeHead(200, { 'Content-Length': BODY.length });
      return res.end(BODY);
    }
    const r = readRange(req, BODY);
    const headers = { 'Content-Length': r.chunk.length, 'Accept-Ranges': 'bytes' };
    if (r.code === 206) headers['Content-Range'] = `bytes ${r.start}-${r.end}/${BODY.length}`;
    res.writeHead(r.code, headers);
    res.end(r.chunk);
  });
  const b = base(server);

  const dir = path.join(ROOT, 'ok');
  const file = { name: 'a.bin', size: BODY.length, sha256: HASH, url: b + '/file' };
  const first = await download.downloadFile(file, dir, null, null, {});
  assert.strictEqual(first.size, BODY.length, '应下载完整大小');
  assert.strictEqual(first.sha256, HASH, '应校验 SHA256');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'a.bin')).equals(BODY), true, '内容应完全一致');

  const again = await download.downloadFile(file, dir, null, null, {});
  assert.strictEqual(again.skipped, true, '哈希一致时应跳过重复下载');

  // 上游把同一模型重新打包时，登记过的旧版指纹要认，别为了几字节差异重下整份权重。
  const repacked = Object.assign({}, file, {
    size: BODY.length + 2336,
    sha256: crypto.createHash('sha256').update('repacked-build').digest('hex'),
    alts: [{ size: BODY.length, sha256: HASH }],
  });
  const kept = await download.downloadFile(repacked, dir, null, null, {});
  assert.strictEqual(kept.skipped, true, '旧版指纹命中时应直接复用本机文件');
  assert.strictEqual(kept.legacy, true, '应标出这是旧版打包');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'a.bin')).equals(BODY), true, '复用后内容不变');

  // 没登记在案的指纹依旧不放行，旧版白名单不能变成“什么都算通过”。
  const stray = await download.verifyFile(
    path.join(dir, 'a.bin'),
    { bytes: BODY.length, exact: true },
    crypto.createHash('sha256').update('someone-else').digest('hex'),
    { alts: [{ size: BODY.length, sha256: 'e'.repeat(64) }] }
  );
  assert.strictEqual(stray.ok, false, '不在白名单的哈希必须拒绝');
  assert.strictEqual(stray.reason, 'sha256');

  // 用旧逻辑“97% 就算完成”会错误地留下这个文件；新逻辑必须删掉并重新下载。
  fs.writeFileSync(path.join(dir, 'a.bin'), BODY.subarray(0, BODY.length - 1));
  const repaired = await download.downloadFile(file, dir, null, null, {});
  assert.strictEqual(repaired.size, BODY.length, '被截断的最终文件必须重新下载');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'a.bin')).equals(BODY), true);

  // 续传：先放一半 .part，服务器支持 Range，最终仍要校验完整哈希。
  const dir2 = path.join(ROOT, 'resume');
  fs.mkdirSync(dir2, { recursive: true });
  const part = path.join(dir2, 'a.bin.part');
  fs.writeFileSync(part, BODY.subarray(0, Math.floor(BODY.length / 2)));
  const resumed = await download.downloadFile(file, dir2, null, null, {});
  assert.strictEqual(resumed.size, BODY.length, '续传后应完整');
  assert.strictEqual(fs.readFileSync(path.join(dir2, 'a.bin')).equals(BODY), true);

  // 服务器忽略 Range 时必须重置 .part，不能把旧字节追加到新响应后面。
  const dir3 = path.join(ROOT, 'no-range');
  fs.mkdirSync(dir3, { recursive: true });
  fs.writeFileSync(path.join(dir3, 'a.bin.part'), Buffer.from('bad-prefix'));
  const noRange = await download.downloadFile(Object.assign({}, file, { url: b + '/no-range' }), dir3, null, null, {});
  assert.strictEqual(noRange.size, BODY.length, '忽略 Range 时应重下而不是追加');
  assert.strictEqual(fs.readFileSync(path.join(dir3, 'a.bin')).equals(BODY), true);

  // 哈希不匹配：必须删除 .part，不能留下可被续传的坏文件。
  const dir4 = path.join(ROOT, 'wrong');
  await assert.rejects(
    download.downloadFile(Object.assign({}, file, { url: b + '/wrong' }), dir4, null, null, {}),
    /SHA256 不匹配/
  );
  assert.strictEqual(fs.existsSync(path.join(dir4, 'a.bin.part')), false, '哈希失败后应清理 .part');
  assert.strictEqual(fs.existsSync(path.join(dir4, 'a.bin')), false, '哈希失败不能落成最终文件');

  // 只收到 97% 就断流：旧逻辑会判“接近大小”通过，新逻辑必须拒绝。
  const dir5 = path.join(ROOT, 'short');
  await assert.rejects(
    download.downloadFile(Object.assign({}, file, { url: b + '/short' }), dir5, null, null, {}),
    /不完整|aborted|socket/i
  );
  assert.strictEqual(fs.existsSync(path.join(dir5, 'a.bin')), false, '短文件不能落成最终文件');

  // 模型库里“已安装”的判断同样要认登记过的旧版大小，否则本机明明有文件却显示未安装。
  const catalog = require('../core/model-catalog');
  fs.writeFileSync(path.join(ROOT, 'legacy.bin'), BODY);
  const fakePack = { id: 'fake', files: [{ name: 'legacy.bin', size: BODY.length + 2336, sha256: 'a'.repeat(64), alts: [{ size: BODY.length, sha256: HASH }] }] };
  const listed = catalog.listWith([fakePack], [ROOT], fs)[0];
  assert.strictEqual(listed.files[0].installed, true, '旧版大小应在模型库里显示为已安装');

  server.close();
  console.log('model download integrity checks passed:', BODY.length, HASH.slice(0, 12));
})().catch(e => {
  console.error(e && e.stack || e);
  process.exit(1);
});
