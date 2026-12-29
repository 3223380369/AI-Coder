const fs = require('fs');
const tool = require('../tools/audio_transcribe');
const media = require('../core/media');
const settings = JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Roaming/AICoder/settings.json', 'utf8'));
const ws = 'D:\\codeagent\\pc\\tmp';

(async () => {
  const asr = await tool.run({ path: 'asr-test-zh.wav', engine: 'local' }, { workspace: ws, settings });
  console.log('=== ASR TOOL ===');
  console.log(JSON.stringify(asr, null, 2));

  const tts = await media.tts('你好，我是AI码匠。现在开始测试中文语音合成。', 'D:\\codeagent\\pc\\tmp\\tts-tool-zh.wav', { settings, voice: 'serena' });
  console.log('=== TTS TOOL ===');
  console.log(JSON.stringify(tts, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
