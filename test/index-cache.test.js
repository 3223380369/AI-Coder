'use strict';

// 增量索引：只重扫改动过的文件，结果与全量一致。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const repomap = require('../core/repomap');
const indexCache = require('../core/index-cache');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'idx-'));
const ws = path.join(tmp, 'ws');
const cacheDir = path.join(tmp, 'cache');
fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });

fs.writeFileSync(path.join(ws, 'src', 'a.js'), 'export function alpha() { return 1; }\nexport const beta = () => 2;\n', 'utf8');
fs.writeFileSync(path.join(ws, 'src', 'b.js'), 'import { alpha } from "./a";\nexport class Gamma { run() { return alpha(); } }\n', 'utf8');
fs.writeFileSync(path.join(ws, 'src', 'c.py'), 'def delta():\n    return 1\n\nclass Epsilon:\n    pass\n', 'utf8');

const files = [
  path.join(ws, 'src', 'a.js'),
  path.join(ws, 'src', 'b.js'),
  path.join(ws, 'src', 'c.py'),
];

// 1. 首次：全部重扫
const first = repomap.build(ws, { files, query: 'alpha', cacheDir });
assert.ok(first.cache, '应当有缓存统计');
assert.strictEqual(first.cache.hit, false, '首次不应命中旧缓存');
assert.strictEqual(first.cache.rescanned, 3, '首次应重扫 3 个文件');
assert.strictEqual(first.cache.reused, 0);
assert.strictEqual(first.cache.saved, true, '缓存应写入成功');
assert.ok(fs.existsSync(first.cache.cacheFile), '缓存文件应存在');
assert.ok(first.files === 3);
const firstSymbols = first.symbolFreq.map(s => s.name + '@' + s.rel).sort();

// 2. 原样再来一次：全部复用，结果一致
const second = repomap.build(ws, { files, query: 'alpha', cacheDir });
assert.strictEqual(second.cache.reused, 3, '没改动时应全部复用');
assert.strictEqual(second.cache.rescanned, 0, '没改动时不应重扫');
assert.strictEqual(second.cache.hit, true);
assert.deepStrictEqual(second.symbolFreq.map(s => s.name + '@' + s.rel).sort(), firstSymbols, '复用后符号结果必须一致');
assert.strictEqual(second.files, 3);
// 引用频率也要一致（说明 token 计数被正确还原）
const key = s => s.name + '@' + s.rel;
const m1 = new Map(first.symbolFreq.map(s => [key(s), s.freq]));
for (const s of second.symbolFreq) assert.strictEqual(s.freq, m1.get(key(s)), '复用后引用频率必须一致：' + s.name);

// 3. 改一个文件：只重扫它
const before = fs.statSync(path.join(ws, 'src', 'a.js'));
fs.writeFileSync(path.join(ws, 'src', 'a.js'), 'export function alpha() { return 1; }\nexport const beta = () => 2;\nexport function omega() { return 9; }\n', 'utf8');
// 保证指纹一定变化（有些文件系统时间精度较粗）
const t = new Date(Date.now() + 2000);
fs.utimesSync(path.join(ws, 'src', 'a.js'), t, t);
const third = repomap.build(ws, { files, query: 'omega', cacheDir });
assert.strictEqual(third.cache.rescanned, 1, '只应重扫改动的 1 个文件');
assert.strictEqual(third.cache.reused, 2, '其余 2 个应复用');
assert.ok(third.symbolFreq.some(s => s.name === 'omega'), '改动后的新符号应出现');
assert.ok(third.symbolFreq.some(s => s.name === 'alpha'), '未改动文件里的符号仍应在');

// 4. 删掉一个文件：缓存条目应被移除
const fewer = [path.join(ws, 'src', 'a.js'), path.join(ws, 'src', 'b.js')];
const fourth = repomap.build(ws, { files: fewer, query: '', cacheDir });
assert.strictEqual(fourth.files, 2);
assert.strictEqual(fourth.cache.removed, 1, '删掉的文件应从缓存里移除');
assert.ok(!fourth.symbolFreq.some(s => s.rel.endsWith('c.py')), '已删文件不应留在结果里');
const raw = JSON.parse(fs.readFileSync(fourth.cache.cacheFile, 'utf8'));
assert.ok(!Object.keys(raw.files).some(k => k.endsWith('c.py')), '缓存文件里也不应留已删文件');

// 5. 关掉缓存＝全量重扫，结果与增量一致
const full = repomap.build(ws, { files, query: 'omega', cache: false });
assert.strictEqual(full.cache, null, '关闭缓存时不应有缓存统计');
assert.deepStrictEqual(
  full.symbolFreq.map(s => s.name + '@' + s.rel).sort(),
  repomap.build(ws, { files, query: 'omega', cacheDir }).symbolFreq.map(s => s.name + '@' + s.rel).sort(),
  '全量与增量的符号结果必须一致'
);

// 6. 缓存文件按工作区分开
const otherWs = path.join(tmp, 'other');
fs.mkdirSync(path.join(otherWs, 'src'), { recursive: true });
fs.writeFileSync(path.join(otherWs, 'src', 'x.js'), 'export const x = 1;\n', 'utf8');
const other = repomap.build(otherWs, { files: [path.join(otherWs, 'src', 'x.js')], query: 'x', cacheDir });
assert.notStrictEqual(other.cache.cacheFile, fourth.cache.cacheFile, '不同工作区必须用不同缓存文件');

// 7. 清理过期缓存
const pruned = indexCache.pruneOld(30, { cacheDir });
assert.ok(pruned.ok);

console.log('index-cache PASS：首次全量、无改动全复用、单文件改动只重扫一个、删文件同步清理、关闭缓存与增量结果一致');
