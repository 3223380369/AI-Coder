'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { inside } = require('./_common');

const MAX_UNCOMPRESSED = 256 * 1024 * 1024;

function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#([0-9]+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripXml(xml) {
  return decodeEntities(String(xml || '')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/a:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\r/g, ''));
}

function zipEntries(buf) {
  let eocd = -1;
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件（找不到 EOCD）');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw new Error('ZIP 中央目录损坏');
    const flags = buf.readUInt16LE(off + 8);
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const uncompSize = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOffset = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString((flags & 0x800) ? 'utf8' : 'latin1');
    out.push({ name, method, compSize, uncompSize, localOffset });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function readZipEntry(buf, entry) {
  if (entry.uncompSize > MAX_UNCOMPRESSED) throw new Error('ZIP 条目过大：' + entry.name);
  const lo = entry.localOffset;
  if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('ZIP 本地头损坏：' + entry.name);
  const nameLen = buf.readUInt16LE(lo + 26);
  const extraLen = buf.readUInt16LE(lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const data = buf.slice(start, start + entry.compSize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error('不支持的 ZIP 压缩方式 ' + entry.method + '：' + entry.name);
}

function readXmlZip(full) {
  const buf = fs.readFileSync(full);
  const entries = zipEntries(buf);
  const byName = new Map(entries.map(e => [e.name, e]));
  return {
    names: entries.map(e => e.name),
    read(name) {
      const e = byName.get(name);
      if (!e) return '';
      return readZipEntry(buf, e).toString('utf8');
    },
    match(re) { return entries.filter(e => re.test(e.name)); },
  };
}

function colIndex(ref) {
  const m = String(ref || '').match(/^([A-Za-z]+)/);
  if (!m) return 0;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function extractXlsx(zip) {
  const shared = [];
  const ss = zip.read('xl/sharedStrings.xml');
  if (ss) {
    for (const m of ss.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/gi)) {
      const texts = [];
      for (const t of m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gi)) texts.push(decodeEntities(t[1]));
      shared.push(texts.join(''));
    }
  }
  const sheets = zip.match(/^xl\/worksheets\/sheet\d+\.xml$/i).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  // 取真实工作表名，别把内部文件路径当标题露出来
  const sheetNames = [];
  try {
    const wb = zip.read('xl/workbook.xml') || '';
    for (const m of wb.matchAll(/<sheet\b[^>]*?name="([^"]*)"/gi)) sheetNames.push(decodeEntities(m[1]));
  } catch (_) {}
  const chunks = [];
  for (let si = 0; si < sheets.length; si++) {
    const sheet = sheets[si];
    const xml = zip.read(sheet.name);
    const rows = [];
    for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/gi)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c[^>]*>([\s\S]*?)<\/c>/gi)) {
        const attrs = c[0].slice(0, c[0].indexOf('>'));
        const type = (attrs.match(/t="([^"]+)"/) || [])[1] || '';
        const ref = (attrs.match(/r="([^"]+)"/) || [])[1] || '';
        let value = '';
        const v = c[1].match(/<v[^>]*>([\s\S]*?)<\/v>/i);
        if (type === 's' && v) value = shared[Number(v[1])] || '';
        else if (type === 'inlineStr') {
          const texts = [];
          for (const t of c[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gi)) texts.push(decodeEntities(t[1]));
          value = texts.join('');
        } else if (v) value = decodeEntities(v[1]);
        if (value !== '') cells[colIndex(ref)] = value;
      }
      if (cells.some(x => x != null && x !== '')) rows.push(cells.join('\t'));
    }
    chunks.push('--- 工作表 ' + (si + 1) + (sheetNames[si] ? '：' + sheetNames[si] : '') + ' ---\n' + rows.join('\n'));
  }
  return chunks.join('\n\n');
}

function extractDocx(zip) {
  const parts = ['word/document.xml'];
  for (const e of zip.match(/^word\/(header|footer)\d+\.xml$/i)) parts.push(e.name);
  return parts.map(name => {
    const xml = zip.read(name);
    return xml ? stripXml(xml) : '';
  }).filter(Boolean).join('\n');
}

function extractPptx(zip) {
  const slides = zip.match(/^ppt\/slides\/slide\d+\.xml$/i).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  return slides.map((e, i) => {
    const xml = zip.read(e.name);
    return '--- 幻灯片 ' + (i + 1) + ' ---\n' + stripXml(xml).trim();
  }).join('\n\n');
}

// PDF 文本抽取：优先用系统的 pdftotext（排版还原更好），
// 没有就退到项目自带的解析库，做到换台电脑也能读 PDF，不用另外装东西。
let pdfjsLib = null;
function loadPdfjs() {
  if (pdfjsLib !== null) return pdfjsLib;
  try {
    const m = require('pdfjs-dist/legacy/build/pdf.js');
    pdfjsLib = (m && typeof m.getDocument === 'function') ? m : (m && m.default) || false;
  } catch (_) {
    pdfjsLib = false;
  }
  return pdfjsLib;
}

async function extractPdfByJs(full) {
  const lib = loadPdfjs();
  if (!lib) return { ok: false, text: '这台机器上没有可用的 PDF 解析组件，也没有 pdftotext。' };
  const data = new Uint8Array(fs.readFileSync(full));
  const baseDir = path.join(__dirname, '..', 'node_modules', 'pdfjs-dist');
  const opt = {
    data,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    cMapUrl: path.join(baseDir, 'cmaps') + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(baseDir, 'standard_fonts') + path.sep,
  };
  const doc = await lib.getDocument(opt).promise;
  const out = [];
  let total = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    let line = '';
    for (const it of tc.items) {
      line += it.str || '';
      if (it.hasEOL) { out.push(line); total += line.length; line = ''; }
    }
    if (line) { out.push(line); total += line.length; }
    out.push('');
    if (total > 4 * 1024 * 1024) { out.push('[内容超长，后面的页没有继续抽取]'); break; }
  }
  try { await doc.destroy(); } catch (_) {}
  return { ok: true, text: out.join('\n') };
}

async function extractPdf(full) {
  const r = spawnSync('pdftotext', ['-layout', full, '-'], { encoding: 'utf8', timeout: 30000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (!r.error && r.status === 0 && String(r.stdout || '').trim()) {
    return { ok: true, text: r.stdout || '' };
  }
  // 系统没有 pdftotext，或抽出来是空的（扫描件、特殊编码），走内置解析。
  try {
    const byJs = await extractPdfByJs(full);
    if (byJs.ok && String(byJs.text || '').trim()) return byJs;
    if (byJs.ok) return { ok: false, text: '这个 PDF 里没有可抽取的文字，可能是扫描件或纯图片，需要先做文字识别。' };
    return byJs;
  } catch (e) {
    return { ok: false, text: 'PDF 解析失败：' + (e && e.message ? e.message : e) };
  }
}

module.exports = {
  name: 'document_extract',
  description: '读取工作区里的 Office/电子书并抽取正文：docx、xlsx、pptx、odt/ods、epub、html、csv、txt、pdf。xlsx 按工作表输出制表符分隔行；pdf 自带解析组件，换台电脑不用另装工具。只读，不执行宏。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '相对工作区的文件路径' },
      max_chars: { type: 'integer', description: '最多返回字符数；0 表示按工具输出预算，默认 120000' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const rel = String(args.path || '');
    let full;
    try { full = inside(ws, rel, { allowOutside: true }); } catch (e) { return { ok: false, output: e.message }; }
    let st;
    try { st = fs.statSync(full); } catch (_) { return { ok: false, output: '文件不存在：' + rel }; }
    if (!st.isFile()) return { ok: false, output: '不是文件：' + rel };
    const capMb = Number((ctx.settings || {}).readCapMb);
    if (capMb > 0 && st.size > capMb * 1024 * 1024) return { ok: false, output: '文件超过 ' + capMb + 'MB（由设置 readCapMb 决定；0=不限），请先拆分或在设置里调大' };
    const ext = path.extname(full).toLowerCase();
    let text = '';
    try {
      if (ext === '.docx') text = extractDocx(readXmlZip(full));
      else if (ext === '.xlsx') text = extractXlsx(readXmlZip(full));
      else if (ext === '.pptx') text = extractPptx(readXmlZip(full));
      else if (ext === '.odt' || ext === '.ods' || ext === '.odp') {
        const z = readXmlZip(full);
        text = stripXml(z.read('content.xml'));
      } else if (ext === '.epub') {
        const z = readXmlZip(full);
        text = z.match(/\.(xhtml|html|htm)$/i).map(e => stripXml(z.read(e.name))).join('\n\n');
      } else if (ext === '.pdf') {
        const r = await extractPdf(full);
        if (!r.ok) return { ok: false, output: r.text };
        text = r.text;
      } else if (['.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.log', '.xml', '.html', '.htm', '.yaml', '.yml'].includes(ext)) {
        text = fs.readFileSync(full, 'utf8');
        if (ext === '.html' || ext === '.htm') text = stripXml(text);
      } else {
        return { ok: false, output: '不支持的文档类型：' + (ext || '无扩展名') };
      }
    } catch (e) {
      return { ok: false, output: '解析失败：' + e.message };
    }
    text = String(text || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
    if (!text) return { ok: false, output: '没有抽取到正文；文档可能是扫描件、加密文件或空文件。' };
    const capRaw = Number(args.max_chars);
    const cap = capRaw === 0 ? Number.MAX_SAFE_INTEGER : Math.max(1000, capRaw || Number(ctx.settings && ctx.settings.toolOutputCap) || 120000);
    const body = text.slice(0, cap);
    return {
      ok: true,
      output: '文件：' + rel + '\n类型：' + ext + '\n字符数：' + text.length + '\n\n' + body + (text.length > cap ? '\n…（已截断 ' + (text.length - cap) + ' 字符）' : ''),
    };
  },
};
