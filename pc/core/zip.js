'use strict';

/**
 * 极简 ZIP 读写：只为“技能包能打包带走、能整包导入”这两件事服务。
 *
 * 不引第三方库，避免打包后再带一个原生依赖；只实现最常见的两种存储方式：
 *   - 方式 0：原样存放
 *   - 方式 8：deflate（用 Node 自带的 zlib 直接解开/压缩）
 * 加密、分卷、ZIP64 一律明确拒绝并说明原因，不静默产出坏包。
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xFF];
  return (crc ^ -1) >>> 0;
}

// 解压时防“压缩炸弹”：解出来的总字节数不超过上限（默认 512MB），单个条目不超过 64MB。
const MAX_TOTAL = 512 * 1024 * 1024;
const MAX_ONE = 64 * 1024 * 1024;

function safeRel(name) {
  const raw = String(name || '').replace(/\\/g, '/');
  if (!raw || raw.endsWith('/')) return '';
  const parts = raw.split('/').filter(p => p && p !== '.');
  if (parts.some(p => p === '..')) return '';
  if (/^[A-Za-z]:/.test(raw) || raw.startsWith('/')) return '';
  return parts.join('/');
}

function read(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (buf.length < 22) return { ok: false, error: '不是有效的 ZIP 文件（太短）' };
  // 找中央目录结尾：签名可能在末尾 64KB 内的任意位置（后面可能有注释）
  let endPos = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65535; i--) {
    if (buf.readUInt32LE(i) === SIG_END) { endPos = i; break; }
  }
  if (endPos < 0) return { ok: false, error: '不是有效的 ZIP 文件（找不到目录结尾）' };
  const count = buf.readUInt16LE(endPos + 10);
  const cdSize = buf.readUInt32LE(endPos + 12);
  const cdOffset = buf.readUInt32LE(endPos + 16);
  if (cdOffset === 0xFFFFFFFF || count === 0xFFFF) return { ok: false, error: '不支持 ZIP64 或分卷压缩包，请用普通 zip' };
  if (cdOffset + cdSize > buf.length) return { ok: false, error: 'ZIP 目录越界，文件可能被截断' };

  const entries = [];
  let p = cdOffset;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CENTRAL) return { ok: false, error: 'ZIP 目录项损坏（第 ' + (i + 1) + ' 项）' };
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const rawName = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x1) return { ok: false, error: '不支持加密的 ZIP：' + rawName };
    const rel = safeRel(rawName);
    if (!rel) continue; // 目录项或非法路径直接跳过
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== SIG_LOCAL) return { ok: false, error: 'ZIP 本地头损坏：' + rel };
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > buf.length) return { ok: false, error: 'ZIP 数据越界：' + rel };
    const raw = buf.slice(dataStart, dataStart + compSize);
    let data = null;
    if (method === 0) data = raw;
    else if (method === 8) {
      try { data = zlib.inflateRawSync(raw); } catch (e) { return { ok: false, error: '解压失败：' + rel + '（' + e.message + '）' }; }
    } else return { ok: false, error: '不支持的压缩方式 ' + method + '：' + rel };
    if (data.length > MAX_ONE) return { ok: false, error: '单个文件解压后超过 64MB：' + rel };
    total += data.length;
    if (total > MAX_TOTAL) return { ok: false, error: '解压总量超过 512MB，已停止' };
    if (crc && crc32(data) !== (crc >>> 0)) return { ok: false, error: '校验不通过（CRC 不符）：' + rel };
    entries.push({ name: rel, data });
    if (size && data.length !== size) {
      // 大小不一致通常说明包被改过，仍然返回但标注出来
      entries[entries.length - 1].sizeMismatch = true;
    }
  }
  return { ok: true, entries };
}

// entries: [{ name, data }]，一律用 deflate，体积小且兼容性好
function create(entries) {
  const list = (entries || []).filter(e => e && e.name && e.data != null);
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const e of list) {
    const name = Buffer.from(String(e.name).replace(/\\/g, '/'), 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4);           // 解压所需版本
    local.writeUInt16LE(0x0800, 6);       // 文件名 UTF-8
    local.writeUInt16LE(8, 8);            // deflate
    local.writeUInt16LE(0, 10);           // 时间
    local.writeUInt16LE(0, 12);           // 日期
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, comp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(SIG_CENTRAL, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, name]));
    offset += local.length + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_END, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(list.length, 8);
  end.writeUInt16LE(list.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, cdBuf, end]);
}

function readFile(zipPath) {
  let buf = null;
  try { buf = fs.readFileSync(zipPath); } catch (e) { return { ok: false, error: '读不到压缩包：' + e.message }; }
  return read(buf);
}

function writeFile(zipPath, entries) {
  try {
    fs.mkdirSync(path.dirname(String(zipPath)), { recursive: true });
    fs.writeFileSync(zipPath, create(entries));
    return { ok: true, path: zipPath, count: (entries || []).length };
  } catch (e) {
    return { ok: false, error: '写压缩包失败：' + e.message };
  }
}

module.exports = { read, create, readFile, writeFile, crc32 };
