'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

function kbDir() { return store.dirs().kb; }
function docFile() { return path.join(kbDir(), 'docs.json'); }
function vecFile() { return path.join(kbDir(), 'vectors.json'); }

function loadDocs() { return store.readJson(docFile(), []); }
function saveDocs(d) { store.writeJson(docFile(), d); }
function loadVecs() { return store.readJson(vecFile(), {}); }
function saveVecs(v) { store.writeJson(vecFile(), v); }

function chunkText(text, size, overlap) {
  const t = String(text || '').replace(/\r\n/g, '\n').trim();
  const n = size || 700, ov = overlap == null ? 100 : overlap;
  const out = [];
  if (!t) return out;
  // 先按段落切，再合并到目标长度
  const paras = t.split(/\n{2,}/);
  let buf = '';
  for (const p of paras) {
    if (!p.trim()) continue;
    if ((buf + '\n\n' + p).length <= n) {
      buf = buf ? buf + '\n\n' + p : p;
    } else {
      if (buf) out.push(buf);
      if (p.length <= n) buf = p;
      else {
        for (let i = 0; i < p.length; i += n - ov) out.push(p.slice(i, i + n));
        buf = '';
      }
    }
  }
  if (buf) out.push(buf);
  return out.slice(0, 2000);
}

function cosine(a, b) {
  const n = Math.min(a.length, b.length);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

// 给已有资料补算向量：入库时嵌入服务没开的话，这里补齐一次，检索才有语义召回。
async function reindex(base) {
  if (!base) return { ok: false, updated: 0, error: '嵌入服务没有启动' };
  const docs = loadDocs();
  const vecs = loadVecs();
  let updated = 0;
  for (const d of docs) {
    const chunks = chunkText(readDocText(d));
    if (!chunks.length) continue;
    const vs = vecs[d.id];
    if (Array.isArray(vs) && vs.length === chunks.length && Array.isArray(vs[0]) && vs[0].length) continue;
    try {
      const r = await embed(chunks, base);
      if (r && r.length === chunks.length) { vecs[d.id] = r; updated++; }
    } catch (_) {}
  }
  if (updated) saveVecs(vecs);
  return { ok: true, updated, total: docs.length };
}

function tokenize(s) {
  const t = String(s || '').toLowerCase();
  const cn = t.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  const en = t.match(/[a-z0-9_]{2,}/g) || [];
  return cn.concat(en);
}

// 中文没有空格，老写法把整句连续汉字当成一个词，只有原文一字不差地出现才命中，
// 结果就是“存进去了、问一句搜不到”。这里改成：整串命中算满分，否则按两字组合的覆盖率打分。
const CN_FILLER = /[的了是在和与就都也还很吗呢吧啊呀哦嘛把被让给对从向于其之而且并或及]/;
function cnBigrams(s) {
  const out = [];
  for (const chunk of String(s || '').match(/[\u4e00-\u9fa5]+/g) || []) {
    for (let i = 0; i + 1 < chunk.length; i++) {
      const g = chunk.slice(i, i + 2);
      if (CN_FILLER.test(g)) continue;
      out.push(g);
    }
  }
  return out;
}

function keywordScore(query, text) {
  const q = String(query || '').toLowerCase().trim();
  const low = String(text || '').toLowerCase();
  if (!q || !low) return 0;
  // 整句原样出现，直接算高度相关。
  if (q.length >= 2 && low.includes(q)) return 1;
  const parts = cnBigrams(q).concat(q.match(/[a-z0-9_]{2,}/g) || []);
  const uniq = Array.from(new Set(parts));
  if (!uniq.length) return (q.length === 1 && low.includes(q)) ? 0.5 : 0;
  let hit = 0;
  for (const g of uniq) if (low.includes(g)) hit++;
  const ratio = hit / uniq.length;
  // 两个字的短问题要求全中；长问题至少中两个且占比过三成，避免只对一个泛词就算命中。
  if (uniq.length <= 2) return hit === uniq.length ? 0.6 : 0;
  if (hit >= 2 && ratio >= 0.34) return ratio;
  return 0;
}

async function embed(texts, base) {
  if (!base) return null;
  const r = await fetch(base + '/v1/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'local', input: texts }),
  });
  if (!r.ok) throw new Error('嵌入失败 HTTP ' + r.status);
  const j = await r.json();
  return (j.data || []).map(x => x.embedding);
}

async function addDoc({ title, text, source, base }) {
  const docs = loadDocs();
  const id = 'k' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const chunks = chunkText(text);
  const doc = { id, title: title || '未命名资料', source: source || '', ts: Date.now(), chars: String(text || '').length, chunks: chunks.length };
  fs.writeFileSync(path.join(kbDir(), id + '.txt'), String(text || ''), 'utf8');
  docs.unshift(doc);
  saveDocs(docs);
  let vecs = loadVecs();
  if (base) {
    try {
      const vs = await embed(chunks, base);
      if (vs) vecs[id] = vs;
      saveVecs(vecs);
    } catch (_) {}
  }
  return doc;
}

function removeDoc(id) {
  saveDocs(loadDocs().filter(d => d.id !== id));
  try { fs.unlinkSync(path.join(kbDir(), id + '.txt')); } catch (_) {}
  const v = loadVecs(); delete v[id]; saveVecs(v);
}

function readDoc(id) {
  if (!/^k[a-z0-9]+$/.test(String(id || ''))) return null;
  const doc = loadDocs().find(d => d.id === id);
  if (!doc) return null;
  return { doc, text: readDocText(doc) };
}

/** 清空知识库：索引、向量和资料原文都删掉，不碰工作区和模型。 */
function clearAll() {
  const docs = loadDocs();
  for (const d of docs) {
    try { fs.unlinkSync(path.join(kbDir(), d.id + '.txt')); } catch (_) {}
  }
  for (const f of fs.readdirSync(kbDir())) {
    if (/^k[a-z0-9]+\.txt$/.test(f)) { try { fs.unlinkSync(path.join(kbDir(), f)); } catch (_) {} }
  }
  saveDocs([]);
  saveVecs({});
  return docs.length;
}

async function search(query, base, topN, minScore, vecFloor) {
  const docs = loadDocs();
  const vecs = loadVecs();
  const floor = typeof minScore === 'number' && minScore >= 0 ? minScore : 0.3;
  // 语义召回的单独门槛：余弦相似度高于它才算相关。
  // 0.55 太松：实测「火星殖民基地的氧气配额」这种完全跑题的句子也能拿到 0.57 命中，
  // 模型随后就会拿一份毫不相干的资料硬答。默认收到 0.65，并允许在设置里调。
  const nf = Number(vecFloor);
  const VEC_FLOOR = Number.isFinite(nf) && nf > 0 ? nf : 0.65;
  let qv = null;
  if (base) {
    try {
      const r = await embed([String(query || '')], base);
      qv = (r && r[0]) || null;
    } catch (_) { qv = null; }
  }
  const scored = [];
  for (const d of docs) {
    // 重新按相同规则切块，保证文本与向量对应
    const chunks = chunkText(readDocText(d));
    let vs = vecs[d.id];
    // 老资料入库时嵌入服务没开，这里现场补算一次并落盘，之后就有语义召回了。
    if (qv && (!Array.isArray(vs) || vs.length !== chunks.length)) {
      try {
        const r = await embed(chunks, base);
        if (r && r.length === chunks.length) { vs = r; vecs[d.id] = r; saveVecs(vecs); }
        else vs = null;
      } catch (_) { vs = null; }
    }
    for (let i = 0; i < chunks.length; i++) {
      const kw = keywordScore(query, chunks[i]);
      const cos = (qv && Array.isArray(vs) && Array.isArray(vs[i])) ? cosine(qv, vs[i]) : 0;
      if (kw >= floor || cos >= VEC_FLOOR) {
        scored.push({ doc: d, text: chunks[i], score: Math.max(kw, cos), kw, cos, idx: i });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  // topN 传 0 表示不限（命中的全部返回）；没传按 5 条。
  const n = Number(topN);
  if (Number.isFinite(n)) return n > 0 ? scored.slice(0, n) : scored;
  return scored.slice(0, 5);
}

function readDocText(doc) {
  try { return fs.readFileSync(path.join(kbDir(), doc.id + '.txt'), 'utf8'); } catch (_) { return ''; }
}

async function addDocWithFile({ title, filePath, base }) {
  const text = fs.readFileSync(filePath, 'utf8');
  return addDoc({ title: title || path.basename(filePath), text, source: filePath, base });
}

function stats() {
  const docs = loadDocs();
  return { docs: docs.length, chars: docs.reduce((n, d) => n + (d.chars || 0), 0) };
}

module.exports = { addDoc, addDocWithFile, removeDoc, readDoc, clearAll, search, reindex, loadDocs, stats, chunkText, embed, kbDir, _test: { keywordScore, cnBigrams, cosine } };
