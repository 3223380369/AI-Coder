'use strict';

// 宽松定位：小模型改中文文件时，常把「贪吃蛇大作战3」写成「贪吃蛇大作战 3」，
// 或者全角半角混着来，于是精确匹配永远失败，改十几次都改不动。
// 这里在精确匹配失败后，去掉空白、统一全角半角与大小写再找一遍；
// 只有归一化后“唯一命中”才允许替换，避免改错位置。

function normChar(ch) {
  if (ch === ' ' || ch === '\t' || ch === '\u3000' || ch === '\r') return '';
  const code = ch.charCodeAt(0);
  let c = ch;
  if (code >= 0xFF01 && code <= 0xFF5E) c = String.fromCharCode(code - 0xFEE0);
  return c.toLowerCase();
}

function normalizeNeedle(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) out += normChar(s[i]);
  return out;
}

// 建立归一化文本与原文索引的对照
function buildMap(text) {
  let norm = '';
  const map = [];
  for (let i = 0; i < text.length; i++) {
    const c = normChar(text[i]);
    if (!c) continue;
    norm += c;
    map.push(i);
  }
  return { norm, map };
}

// 返回 { start, end, text } 或 null；text 是原文里对应的那一段
function looseFind(text, oldText) {
  const needle = normalizeNeedle(oldText);
  if (needle.length < 3) return null;
  const { norm, map } = buildMap(text);
  const first = norm.indexOf(needle);
  if (first === -1) return null;
  if (norm.indexOf(needle, first + 1) !== -1) return null;
  const start = map[first];
  const end = map[first + needle.length - 1] + 1;
  return { start, end, text: text.slice(start, end) };
}

module.exports = { normalizeNeedle, looseFind, suggestLines };

// 找不到原文时，给出文件里最接近的几行，让模型照抄真实内容，别继续瞎猜。
function suggestLines(text, oldText, max) {
  const lines = String(text || '').split(/\r?\n/);
  const pieces = String(oldText || '').split(/[^\p{L}\p{N}]+/u)
    .map((s) => normalizeNeedle(s))
    .filter((s) => s.length >= 2);
  if (!pieces.length) return [];
  const out = [];
  const limit = max || 3;
  for (let i = 0; i < lines.length && out.length < limit; i++) {
    const lineNorm = normalizeNeedle(lines[i]);
    if (!lineNorm) continue;
    if (pieces.some((p) => lineNorm.indexOf(p) !== -1)) {
      out.push('第 ' + (i + 1) + ' 行：' + lines[i].trim().slice(0, 160));
    }
  }
  return out;
}
