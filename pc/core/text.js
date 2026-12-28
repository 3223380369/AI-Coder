'use strict';
// Windows 控制台里 npm/cmd 的错误信息常是 GBK；直接按 UTF-8 解会变成一串 “�”。
// 先按 UTF-8 解，发现替换字符就用 GBK 重解一次，保留原始中文。
function decodeChunk(chunk) {
  if (chunk == null) return '';
  if (typeof chunk === 'string') return chunk;
  const utf8 = chunk.toString('utf8');
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    const TextDecoderImpl = global.TextDecoder || require('util').TextDecoder;
    const gbk = new TextDecoderImpl('gbk').decode(chunk);
    if (!gbk.includes('\uFFFD')) return gbk;
  } catch (_) {}
  return utf8;
}

module.exports = { decodeChunk };
