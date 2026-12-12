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

function tokenize(s) {
  const t = String(s || '').toLowerCase();
  const cn = t.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  const en = t.match(/[a-z0-9_]{2,}/g) || [];
  return cn.concat(en);
}

function keywordScore(query, text) {
  const qs = tokenize(query);
  if (!qs.length) return 0;
  let hit = 0;
  for (const q of qs) if (text.includes(q)) hit++;
  return hit / qs.length;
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

function search(query, base, topN) {
  const docs = loadDocs();
  const vecs = loadVecs();
  const qTokens = tokenize(query);
  const scored = [];
  for (const d of docs) {
    // 重新按相同规则切块，保证文本与向量对应
    const chunks = chunkText(readDocText(d));
    const vs = vecs[d.id];
    if (vs && base && vs.length === chunks.length) {
      // 有向量时先用关键词粗筛，避免每次请求都做嵌入
      for (let i = 0; i < chunks.length; i++) {
        const kw = keywordScore(query, chunks[i]);
        if (kw > 0) scored.push({ doc: d, text: chunks[i], score: kw, idx: i });
      }
    } else {
      for (let i = 0; i < chunks.length; i++) {
        const kw = keywordScore(query, chunks[i]);
        if (kw > 0) scored.push({ doc: d, text: chunks[i], score: kw, idx: i });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topN || 5);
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

module.exports = { addDoc, addDocWithFile, removeDoc, readDoc, clearAll, search, loadDocs, stats, chunkText, embed, kbDir };
