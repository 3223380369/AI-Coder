'use strict';

// 压缩包：技能包要能整包带走、整包装回来。
// 这里验三件事：自己写的包自己能读回来；外部常见压缩包（目录项、多层目录）能读；坏包和越界路径必须被拒。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const zip = require('../core/zip');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-'));

// 1. 写→读：中文名、嵌套目录、二进制内容都要原样回来
const files = [
  { name: '技能名/SKILL.md', data: Buffer.from('# 表格清洗\n\n把表格里的空行去掉。\n', 'utf8') },
  { name: '技能名/scripts/clean.js', data: Buffer.from('console.log("hi");\n', 'utf8') },
  { name: '技能名/assets/bin.dat', data: Buffer.from([0, 1, 2, 250, 251, 252]) },
];
const zipPath = path.join(tmp, 'demo.zip');
const w = zip.writeFile(zipPath, files);
assert.ok(w.ok, '写压缩包应成功：' + (w.error || ''));
assert.ok(fs.statSync(zipPath).size > 100, '压缩包不应为空');

const r = zip.readFile(zipPath);
assert.ok(r.ok, '读压缩包应成功：' + (r.error || ''));
assert.strictEqual(r.entries.length, 3, '应读回 3 个文件');
const md = r.entries.find(e => e.name.endsWith('SKILL.md'));
assert.ok(md && md.data.toString('utf8').includes('表格清洗'), '中文文件名与正文都要原样');
const bin = r.entries.find(e => e.name.endsWith('bin.dat'));
assert.deepStrictEqual([...bin.data], [0, 1, 2, 250, 251, 252], '二进制内容不能变形');

// 2. 目录项（以 / 结尾的条目）要被忽略，不当成文件
const withDir = zip.create([
  { name: 'demo/', data: Buffer.alloc(0) },
  { name: 'demo/SKILL.md', data: Buffer.from('# x', 'utf8') },
]);
const r2 = zip.read(withDir);
assert.ok(r2.ok);
assert.strictEqual(r2.entries.length, 1, '目录项应被跳过');

// 3. 越界路径必须拒绝（防止解包写到别的目录）
const evil = zip.create([
  { name: '../../etc/passwd', data: Buffer.from('x') },
  { name: 'C:/windows/evil.txt', data: Buffer.from('x') },
  { name: 'ok/id.txt', data: Buffer.from('x') },
]);
const r3 = zip.read(evil);
assert.strictEqual(r3.entries.length, 1, '只保留安全的相对路径');
assert.strictEqual(r3.entries[0].name, 'ok/id.txt');

// 4. 校验和不对要报错，而不是把坏数据当正常
// 用“只存放不压缩”的包来验：正文原样在文件里，改一个字节就能造出 CRC 不符
function storedZip(name, text) {
  const nm = Buffer.from(name, 'utf8');
  const data = Buffer.from(text, 'utf8');
  const crc = zip.crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nm.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0x0800, 8);
  cd.writeUInt16LE(0, 10);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(data.length, 20);
  cd.writeUInt32LE(data.length, 24);
  cd.writeUInt16LE(nm.length, 28);
  cd.writeUInt32LE(0, 42);
  const body = Buffer.concat([local, nm, data]);
  const central = Buffer.concat([cd, nm]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, central, end]);
}

const bad = Buffer.from(storedZip('a/SKILL.md', 'hello world'));
const idx = bad.indexOf(Buffer.from('hello world'));
assert.ok(idx > 0, '找不到正文位置，测试构造有误');
bad[idx] = 0x48; // 改坏正文，CRC 就对不上
const r4 = zip.read(bad);
assert.ok(!r4.ok && /CRC|校验/.test(r4.error), 'CRC 不符应报错，实际：' + (r4.error || '未报错'));

// 5. 不是 zip 的文件给出人话
const r5 = zip.read(Buffer.from('这是一个普通文本文件，不是压缩包'));
assert.ok(!r5.ok && r5.error.includes('ZIP'), '非压缩包要说清楚');

// 6. 外部压缩包也要能读：手工拼一个“只存放不压缩”的包（很多工具默认就这么存）
const r6 = zip.read(storedZip('a/SKILL.md', '# 存放方式'));
assert.ok(r6.ok && r6.entries[0].data.toString('utf8') === '# 存放方式', '存放方式（不压缩）也要能读');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('zip PASS：自写自读、中文名、二进制、目录项、越界路径、CRC 校验、存放方式都符合预期');
