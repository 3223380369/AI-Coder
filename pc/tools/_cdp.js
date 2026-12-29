'use strict';

// 跟浏览器内核说话的公共小工具：找个空闲端口、读调试端口上的页面清单、连上调试通道。
// 网页自测和网页登录两处都要用，抽出来避免两份实现各修各的。
const http = require('http');
const net = require('net');
const crypto = require('crypto');

function freePort() {
  return new Promise(resolve => {
    const s = net.createServer();
    s.once('error', () => resolve(9333));
    s.listen(0, '127.0.0.1', () => {
      const p = s.address() && s.address().port;
      s.close(() => resolve(p));
    });
  });
}

function httpJson(port, p) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout: 1500 }, res => {
      let s = '';
      res.on('data', d => s += d);
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

const wait = ms => new Promise(r => setTimeout(r, ms));

function writeFrame(socket, opcode, payload) {
  const len = payload.length;
  let header;
  const mask = crypto.randomBytes(4);
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode;
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  try { socket.write(Buffer.concat([header, mask, masked])); } catch (_) {}
}

// 极简 WebSocket 客户端（只在运行环境没有全局 WebSocket 时启用）
function rawSocket(url) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: u.hostname, port: u.port || 80, path: u.pathname + (u.search || ''),
      headers: {
        Connection: 'Upgrade', Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key,
      },
    });
    req.on('upgrade', (res, socket) => {
      socket.setNoDelay(true);
      let buf = Buffer.alloc(0);
      const handlers = { message: null, close: null };
      const emit = (text) => { if (handlers.message) handlers.message(text); };
      let frag = '';
      socket.on('data', chunk => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
          const b0 = buf[0];
          const b1 = buf[1];
          const opcode = b0 & 0x0f;
          const masked = (b1 & 0x80) === 0x80;
          let len = b1 & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2); off = 4;
          } else if (len === 127) {
            if (buf.length < 10) return;
            len = Number(buf.readBigUInt64BE(2)); off = 10;
          }
          const maskLen = masked ? 4 : 0;
          if (buf.length < off + maskLen + len) return;
          let payload = buf.slice(off + maskLen, off + maskLen + len);
          if (masked) {
            const mask = buf.slice(off, off + 4);
            payload = Buffer.from(payload);
            for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
          }
          buf = buf.slice(off + maskLen + len);
          if (opcode === 0x8) { if (handlers.close) handlers.close(); try { socket.end(); } catch (_) {} return; }
          if (opcode === 0x9) { writeFrame(socket, 0xa, payload); continue; }
          if (opcode === 0x1) {
            const s = payload.toString('utf8');
            if ((b0 & 0x80) === 0) { frag += s; continue; }
            if (frag) { frag += s; emit(frag); frag = ''; } else emit(s);
          } else if (opcode === 0x0) {
            frag += payload.toString('utf8');
            if ((b0 & 0x80) === 0x80) { emit(frag); frag = ''; }
          }
        }
      });
      socket.on('error', () => { if (handlers.close) handlers.close(); });
      socket.on('close', () => { if (handlers.close) handlers.close(); });
      resolve({
        send(text) { writeFrame(socket, 0x1, Buffer.from(text, 'utf8')); },
        onMessage(fn) { handlers.message = fn; },
        onClose(fn) { handlers.close = fn; },
        close() { try { socket.end(); } catch (_) {} },
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function connect(url) {
  if (typeof WebSocket === 'function') {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('连接调试通道超时')), 8000);
      ws.onopen = () => { clearTimeout(t); res(); };
      ws.onerror = () => { clearTimeout(t); rej(new Error('调试通道连接失败')); };
    });
    return {
      send: (text) => ws.send(text),
      onMessage: (fn) => { ws.onmessage = (e) => fn(String(e.data)); },
      onClose: (fn) => { ws.onclose = fn; },
      close: () => { try { ws.close(); } catch (_) {} },
    };
  }
  return rawSocket(url);
}

module.exports = { freePort, httpJson, wait, connect, writeFrame, rawSocket };
