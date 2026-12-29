// 云端语音：口令、音色、超时；学术检索口令；媒体提示词长度上限
const media = require('D:/codeagent/pc/core/media.js');
const engines = require('D:/codeagent/pc/core/research-engines.js');

let seen = null;
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  seen = { url: String(url), auth: (opts && opts.headers && (opts.headers.authorization || opts.headers.Authorization)) || '', body: opts && opts.body ? String(opts.body).slice(0, 200) : '' };
  const buf = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(2048)]);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return { ok: true, status: 200, headers: { get: () => 'audio/wav' }, arrayBuffer: async () => ab };
};

(async () => {
  try {
    const r = await media.tts('测试一段话', Object.assign({}, {
      ttsEngine: 'openai', ttsLocalModel: '',
      ttsApiUrl: 'http://127.0.0.1:1/v1/audio/speech', ttsApiKey: 'sk-abc', ttsVoice: 'nova', ttsApiTimeoutSec: 7,
    }));
    console.log('云端语音请求地址：' + (seen && seen.url));
    console.log('请求头口令：' + (seen && seen.auth));
    console.log('请求体里的音色：' + /nova/.test((seen && seen.body) || ''));
    console.log('返回音频字节：' + (r && (r.length || (r.data && r.data.length) || '已返回')));
  } catch (e) {
    console.log('云端语音失败：' + e.message);
  }

  // 学术检索口令：直接看请求头里有没有 x-api-key
  let headerSeen = '';
  const opts = {
    settings: { semanticScholarApiKey: 'sch-xyz' },
    fetchText: async (url, lim, headers) => {
      headerSeen = JSON.stringify(headers);
      return JSON.stringify({ data: [{ title: '论文A', url: 'https://x/a', abstract: '摘要', year: '2024' }] });
    },
  };
  const fn = (engines.__test && engines.__test.searchSemantic) || null;
  console.log('学术检索函数是否可直接调用：' + (fn ? '是' : '否（只能读代码确认）'));
  if (fn) {
    const rows = await fn('扩散模型', 1, opts);
    console.log('学术检索请求头：' + headerSeen + '，返回 ' + rows.length + ' 条');
  }
})();
