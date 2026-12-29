const audio = require('D:/codeagent/pc/core/audio-engine.js');
const settings = {
  musicLocalModelDir: 'D:/codeagent/dl/music', musicLocalFamily: 'ace_music', musicLocalBackend: 'cpu',
  musicLocalThreads: 5, musicLocalSteps: 11, musicLocalDurationSec: 42, musicLocalLyrics: '啦啦啦',
  musicLocalMemSaver: true, musicLocalTimeoutSec: 77,
};
const a = audio.buildArgs({ prompt: '钢琴' }, settings, 'D:/codeagent/build/musictest/b.wav');
console.log('参数串：' + a.argv.join(' '));
const b = audio.buildArgs({ prompt: '钢琴' }, Object.assign({}, settings, { musicLocalMemSaver: false, musicLocalLyrics: '' }), 'D:/codeagent/build/musictest/c.wav');
console.log('关掉省内存后：' + b.argv.join(' '));
