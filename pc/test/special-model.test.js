'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const media = require('../core/media');
const music = require('../tools/music_generate');
const translate = require('../tools/translate_text');

function wavBytes() {
  const n = 800;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-coder-special-'));
  const wav = wavBytes();
  let ttsBody = null;
  let musicBody = null;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      if (req.url === '/v1/audio/speech') {
        ttsBody = JSON.parse(body || '{}');
        res.writeHead(200, { 'content-type': 'audio/wav' });
        res.end(wav);
      } else if (req.url === '/music') {
        musicBody = JSON.parse(body || '{}');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ audio_base64: wav.toString('base64') }));
      } else {
        res.writeHead(404); res.end('not found');
      }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const ttsOut = path.join(dir, 'tts.wav');
  const ttsSettings = {
    ttsEngine: 'api', ttsApiUrl: 'http://127.0.0.1:' + port + '/v1/audio/speech',
    ttsApiModel: 'test-tts', ttsVoice: 'test-voice', ttsFormat: 'wav', ttsApiTimeoutSec: 20,
    ttsMaxChars: 0, ttsTimeoutSec: 60,
  };
  const tr = await media.tts('你好，专用 TTS 测试。', ttsOut, { settings: ttsSettings });
  assert.ok(tr.ok && fs.existsSync(ttsOut), 'TTS API 应生成文件');
  assert.strictEqual(ttsBody.input, '你好，专用 TTS 测试。');
  assert.strictEqual(ttsBody.model, 'test-tts');
  assert.strictEqual(ttsBody.voice, 'test-voice');

  const ws = path.join(dir, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  const mg = await music.run({ prompt: '轻快的电子音乐', path: 'out/test.wav', duration: 8, format: 'wav' }, {
    workspace: ws,
    settings: { musicGenEngine: 'api', musicGenUrl: 'http://127.0.0.1:' + port + '/music', musicGenModel: 'musicgen-test', musicGenTimeoutSec: 20, toolOutputCap: 0 },
  });
  assert.ok(mg.ok, '音乐生成应成功：' + mg.output);
  assert.ok(fs.existsSync(path.join(ws, 'out/test.wav')), '音乐文件应写入工作区');
  assert.strictEqual(musicBody.prompt, '轻快的电子音乐');
  assert.strictEqual(musicBody.model, 'musicgen-test');
  assert.strictEqual(musicBody.duration, 8);

  const tr2 = await translate.run({ text: 'hello world', target: '简体中文', out: 'out/zh.txt' }, {
    workspace: ws,
    settings: { translateEngine: 'main' },
    base: {},
    complete: async () => '你好，世界',
  });
  assert.ok(tr2.ok, '翻译应成功');
  assert.ok(fs.readFileSync(path.join(ws, 'out/zh.txt'), 'utf8').includes('你好，世界'));

  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('special model checks passed');
})().catch(e => { console.error(e); process.exit(1); });
