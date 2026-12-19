'use strict';
// 二进制检查：图片要认得出真实宽高与位深，容器要认出类型，别再一律“未知”。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tool = require('../tools/binary_inspect');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'bi-'));
function save(name, buf) {
  const p = path.join(ws, name);
  fs.writeFileSync(p, buf);
  return name;
}
async function inspect(name, extra) {
  const r = await tool.run(Object.assign({ path: name }, extra || {}), { workspace: ws });
  assert(r.ok, '检查失败：' + r.output);
  return JSON.parse(r.output);
}

function png(width, height, colorType) {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b[24] = 8;
  b[25] = colorType == null ? 6 : colorType;
  return b;
}

function jpeg(width, height) {
  const b = Buffer.alloc(20);
  b[0] = 0xff; b[1] = 0xd8;
  b[2] = 0xff; b[3] = 0xc0;
  b.writeUInt16BE(11, 4); // 段长
  b[6] = 8;
  b.writeUInt16BE(height, 7);
  b.writeUInt16BE(width, 9);
  b[11] = 3;
  return b;
}

function gif(width, height, frames) {
  const head = Buffer.from('GIF89a', 'latin1');
  const body = Buffer.alloc(7);
  body.writeUInt16LE(width, 0);
  body.writeUInt16LE(height, 2);
  const f = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) { f[i * 2] = 0x21; f[i * 2 + 1] = 0xf9; }
  return Buffer.concat([head, body, f]);
}

function bmp(width, height, depth) {
  const b = Buffer.alloc(30);
  b.write('BM', 0, 'latin1');
  b.writeInt32LE(width, 18);
  b.writeInt32LE(height, 22);
  b.writeUInt16LE(depth, 28);
  return b;
}

function webpVp8x(width, height) {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'latin1');
  b.write('WEBP', 8, 'latin1');
  b.write('VP8X', 12, 'latin1');
  b[20] = 0x10; // alpha
  b.writeUIntLE(width - 1, 24, 3);
  b.writeUIntLE(height - 1, 27, 3);
  return b;
}

(async () => {
  // 1. PNG：尺寸与透明通道
  const a = await inspect(save('a.png', png(1280, 720)));
  assert.strictEqual(a.format, 'PNG');
  assert.strictEqual(a.width, 1280);
  assert.strictEqual(a.height, 720);
  assert.strictEqual(a.bitDepth, 8);
  assert.strictEqual(a.alpha, true, 'colorType 6 必须标有透明通道');
  assert.strictEqual(a.strings, undefined, '图片默认不该提取字符串');

  // 2. JPEG：宽高解析
  const b = await inspect(save('b.jpg', jpeg(640, 480)));
  assert.strictEqual(b.format, 'JPEG');
  assert.strictEqual(b.width, 640);
  assert.strictEqual(b.height, 480);

  // 3. GIF：动图帧数
  const c = await inspect(save('c.gif', gif(320, 200, 3)));
  assert.strictEqual(c.format, 'GIF');
  assert.strictEqual(c.width, 320);
  assert.strictEqual(c.height, 200);
  assert.strictEqual(c.frames, 3);

  // 4. BMP 与 WEBP
  const d = await inspect(save('d.bmp', bmp(96, 48, 24)));
  assert.strictEqual(d.format, 'BMP');
  assert.strictEqual(d.width, 96);
  assert.strictEqual(d.height, 48);
  assert.strictEqual(d.bitDepth, 24);

  const e = await inspect(save('e.webp', webpVp8x(800, 600)));
  assert.strictEqual(e.format, 'WEBP');
  assert.strictEqual(e.width, 800);
  assert.strictEqual(e.height, 600);
  assert.strictEqual(e.alpha, true);
  assert.strictEqual(e.animated, false);

  // 5. 容器：PDF / ZIP / MP4 / WAV / SQLite
  const pdf = await inspect(save('x.pdf', Buffer.from('%PDF-1.7\n...', 'latin1')));
  assert.strictEqual(pdf.format, 'PDF');
  assert.strictEqual(pdf.version, '1.7');

  const zip = await inspect(save('x.zip', Buffer.from('PK\x03\x04rest', 'latin1')));
  assert(/ZIP/.test(zip.format));

  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(8)]);
  const mp = await inspect(save('x.mp4', mp4));
  assert(/ISO 媒体容器/.test(mp.format));
  assert.strictEqual(mp.brand, 'isom');

  const wav = Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.alloc(4), Buffer.from('WAVEfmt ', 'latin1')]);
  assert.strictEqual((await inspect(save('x.wav', wav))).format, 'WAV 音频');

  const sqlite = Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(16)]);
  assert.strictEqual((await inspect(save('x.db', sqlite))).format, 'SQLite 数据库');

  // 6. 真不认识的东西仍然如实报未知，不瞎猜
  const unknown = await inspect(save('x.bin', Buffer.from('hello world, not a known format', 'latin1')));
  assert(/未知/.test(unknown.format));

  // 7. 可执行文件仍走原逻辑（Windows 上读本机 notepad 副本）
  if (process.platform === 'win32' && fs.existsSync('C:\\Windows\\System32\\notepad.exe')) {
    const pe = await inspect(save('np.exe', fs.readFileSync('C:\\Windows\\System32\\notepad.exe')), { max_mb: 8 });
    assert(/^PE/.test(pe.format), '可执行文件仍要认出 PE');
    assert(pe.sections && pe.sections.length > 0);
    assert(pe.strings, '可执行文件默认仍提取字符串');
  }

  // 8. 越界路径必须拒绝（守卫直接抛错，由上层转成错误提示）
  let rejected = false;
  try {
    await tool.run({ path: '../../etc/passwd' }, { workspace: ws });
  } catch (err) {
    rejected = /工作区/.test(String(err && err.message));
  }
  assert(rejected, '工作区外路径必须被拒绝');

  fs.rmSync(ws, { recursive: true, force: true });
  console.log('binary-inspect PASS');
})().catch(e => { console.error(e); process.exit(1); });
