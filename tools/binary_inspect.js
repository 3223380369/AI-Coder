'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

function entropy(buf) {
  if (!buf.length) return 0;
  const c = new Array(256).fill(0);
  for (let i = 0; i < buf.length; i++) c[buf[i]]++;
  let h = 0;
  for (let i = 0; i < 256; i++) if (c[i]) { const p = c[i] / buf.length; h -= p * Math.log2(p); }
  return Math.round(h * 100) / 100;
}

function rvaToOff(rva, sections) {
  for (const s of sections) {
    if (rva >= s.va && rva < s.va + Math.max(s.vsize, s.rawSize)) return s.raw + (rva - s.va);
  }
  return -1;
}

function cstr(buf, off, max) {
  if (off < 0 || off >= buf.length) return '';
  let end = off;
  const lim = Math.min(buf.length, off + (max || 256));
  while (end < lim && buf[end]) end++;
  return buf.toString('latin1', off, end);
}

function peInfo(buf) {
  const pe = buf.readUInt32LE(0x3c);
  if (pe + 24 > buf.length || buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') return null;
  const machine = buf.readUInt16LE(pe + 4);
  const nsec = buf.readUInt16LE(pe + 6);
  const optSize = buf.readUInt16LE(pe + 20);
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const is64 = magic === 0x20b;
  const entry = buf.readUInt32LE(opt + 16);
  const imageBase = is64 ? Number(buf.readBigUInt64LE(opt + 24)) : buf.readUInt32LE(opt + 28);
  const subsystem = buf.readUInt16LE(opt + 68);
  const dirOff = opt + (is64 ? 112 : 96);
  const importRva = dirOff + 8 + 4 <= buf.length ? buf.readUInt32LE(dirOff + 8) : 0;
  const sections = [];
  const secOff = opt + optSize;
  for (let i = 0; i < nsec && secOff + i * 40 + 40 <= buf.length; i++) {
    const o = secOff + i * 40;
    const name = cstr(buf, o, 8);
    const vsize = buf.readUInt32LE(o + 8);
    const va = buf.readUInt32LE(o + 12);
    const rawSize = buf.readUInt32LE(o + 16);
    const raw = buf.readUInt32LE(o + 20);
    const chars = buf.readUInt32LE(o + 36);
    const data = raw + rawSize <= buf.length && rawSize > 0 ? buf.subarray(raw, Math.min(raw + rawSize, raw + 1024 * 1024)) : Buffer.alloc(0);
    sections.push({ name, va, vsize, raw, rawSize, chars, entropy: entropy(data) });
  }
  const imports = [];
  if (importRva) {
    let off = rvaToOff(importRva, sections);
    for (let n = 0; off > 0 && n < 40 && off + 20 <= buf.length; n++, off += 20) {
      const oft = buf.readUInt32LE(off);
      const nameRva = buf.readUInt32LE(off + 12);
      const ft = buf.readUInt32LE(off + 16);
      if (!oft && !nameRva && !ft) break;
      const dll = cstr(buf, rvaToOff(nameRva, sections), 128);
      const funcs = [];
      let thunkOff = rvaToOff(oft || ft, sections);
      for (let k = 0; thunkOff > 0 && k < 80 && thunkOff + (is64 ? 8 : 4) <= buf.length; k++) {
        const val = is64 ? Number(buf.readBigUInt64LE(thunkOff)) : buf.readUInt32LE(thunkOff);
        if (!val) break;
        const ordinal = is64 ? (val >>> 63) === 1 : (val & 0x80000000) !== 0;
        if (!ordinal) {
          const nm = cstr(buf, rvaToOff(val & 0x7fffffff, sections) + 2, 128);
          if (nm) funcs.push(nm);
        } else funcs.push('#' + (val & 0xffff));
        thunkOff += is64 ? 8 : 4;
      }
      if (dll) imports.push({ dll, funcs });
    }
  }
  return { format: is64 ? 'PE32+' : 'PE32', machine: '0x' + machine.toString(16), entry: '0x' + entry.toString(16), imageBase: '0x' + imageBase.toString(16), subsystem, sections, imports };
}

function elfInfo(buf) {
  if (buf.length < 52 || buf[0] !== 0x7f || buf.toString('latin1', 1, 4) !== 'ELF') return null;
  const cls = buf[4] === 2 ? 64 : 32;
  const le = buf[5] !== 2;
  const u16 = o => le ? buf.readUInt16LE(o) : buf.readUInt16BE(o);
  const u32 = o => le ? buf.readUInt32LE(o) : buf.readUInt32BE(o);
  const u64 = o => Number(le ? buf.readBigUInt64LE(o) : buf.readBigUInt64BE(o));
  const type = u16(16);
  const machine = u16(18);
  const entry = cls === 64 ? u64(24) : u32(24);
  const shoff = cls === 64 ? u64(40) : u32(32);
  const shentsize = u16(cls === 64 ? 58 : 46);
  const shnum = u16(cls === 64 ? 60 : 48);
  const shstrndx = u16(cls === 64 ? 62 : 50);
  const sections = [];
  if (shoff > 0 && shstrndx < shnum && shoff + shnum * shentsize <= buf.length) {
    const strOff = shoff + shstrndx * shentsize;
    const strTab = cls === 64 ? u64(strOff + 24) : u32(strOff + 16);
    const strSize = cls === 64 ? u64(strOff + 32) : u32(strOff + 20);
    for (let i = 0; i < shnum && i < 80; i++) {
      const o = shoff + i * shentsize;
      const nameOff = u32(o);
      const name = cstr(buf, strTab + nameOff, 64);
      const size = cls === 64 ? u64(o + 32) : u32(o + 20);
      const off = cls === 64 ? u64(o + 24) : u32(o + 16);
      const data = off + size <= buf.length && size > 0 ? buf.subarray(off, Math.min(off + size, off + 1024 * 1024)) : Buffer.alloc(0);
      sections.push({ name, size, offset: off, entropy: entropy(data) });
    }
  }
  return { format: 'ELF' + cls, endian: le ? 'little' : 'big', type, machine: '0x' + machine.toString(16), entry: '0x' + entry.toString(16), sections };
}

function machoInfo(buf) {
  if (buf.length < 32) return null;
  const magic = buf.readUInt32LE(0);
  if (![0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(magic)) return null;
  const is64 = magic === 0xfeedfacf || magic === 0xcffaedfe;
  return { format: is64 ? 'Mach-O 64' : 'Mach-O 32', cputype: '0x' + buf.readUInt32LE(4).toString(16), filetype: buf.readUInt32LE(12), ncmds: buf.readUInt32LE(16) };
}

function stringsOf(buf) {
  const ascii = buf.toString('latin1').match(/[\x20-\x7e]{5,}/g) || [];
  const utf16 = [];
  const re = /(?:[\x20-\x7e]\x00){5,}/g;
  const s = buf.toString('latin1');
  let m;
  while ((m = re.exec(s)) && utf16.length < 200) utf16.push(m[0].replace(/\x00/g, ''));
  const uniq = Array.from(new Set(ascii)).slice(0, 300);
  return { ascii: uniq, utf16: Array.from(new Set(utf16)).slice(0, 100) };
}

module.exports = {
  name: 'binary_inspect',
  description: '静态解析 PE/ELF/Mach-O 二进制与文件熵、字符串：架构、入口、节区、导入 DLL/函数、可疑加壳熵值。只读，不执行、不调试、不注入。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的二进制文件' },
      max_mb: { type: 'integer', description: '读取上限 MB，默认 64' },
      strings: { type: 'boolean', description: '是否提取可打印字符串，默认 true' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace || '.');
    const file = inside(ws, args.path || '');
    let st;
    try { st = fs.statSync(file); } catch (e) { return { ok: false, output: e.message }; }
    const max = Math.max(1, Number(args.max_mb) || 64) * 1024 * 1024;
    if (st.size > max) return { ok: false, output: '文件 ' + (st.size / 1048576).toFixed(1) + 'MB，超过读取上限；调大 max_mb' };
    const buf = fs.readFileSync(file);
    const info = peInfo(buf) || elfInfo(buf) || machoInfo(buf) || { format: '未知（不是 PE/ELF/Mach-O，可能是脚本、压缩包或数据文件）' };
    info.size = st.size;
    info.sha256 = require('crypto').createHash('sha256').update(buf).digest('hex');
    info.entropy = entropy(buf);
    if (args.strings !== false) info.strings = stringsOf(buf);
    return { ok: true, output: JSON.stringify(info, null, 2).slice(0, 26000) };
  },
};
