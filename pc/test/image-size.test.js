'use strict';
const assert = require('assert');
const { choose } = require('../core/image-size');

function hw(vramGB, cores, totalGB) {
  return { vramGB, cores, totalGB, freeGB: totalGB };
}

const explicit = choose({}, { width: 768, height: 512, family: 'z-image', hardware: hw(0, 8, 16) });
assert.strictEqual(explicit.width, 768);
assert.strictEqual(explicit.height, 512);
assert.strictEqual(explicit.auto, false);

const gpu24 = choose({}, { family: 'z-image', hardware: hw(24, 16, 64) });
assert.strictEqual(gpu24.width, 1536);
assert.strictEqual(gpu24.height, 1536);
assert.strictEqual(gpu24.auto, true);

const cpuSmall = choose({}, { family: 'z-image', hardware: hw(0, 8, 16) });
assert.strictEqual(cpuSmall.width, 512, '8 核 16GB 不应强行 1024');

const cpu32 = choose({}, { family: 'z-image', hardware: hw(0, 32, 64) });
assert.strictEqual(cpu32.width, 1024, '32 核 64GB 可以上 1024');

const sd12 = choose({}, { family: 'sd15', hardware: hw(12, 8, 32) });
assert.strictEqual(sd12.width, 1024);

const fixed = choose({ imageLocalAutoSize: false, imageLocalWidth: 896, imageLocalHeight: 640 }, { family: 'z-image', hardware: hw(24, 16, 64) });
assert.strictEqual(fixed.width, 896);
assert.strictEqual(fixed.height, 640);
assert.strictEqual(fixed.auto, false);

const capped = choose({ imageMaxSide: 1280 }, { family: 'z-image', hardware: hw(24, 16, 64) });
assert.strictEqual(capped.width, 1280);

const portrait = choose({}, { family: 'z-image', hardware: hw(24, 16, 64), prompt: '竖版海报，雨夜街头' });
assert(portrait.height > portrait.width, '竖版海报必须高于宽');
assert(Math.abs(portrait.width / portrait.height - 3 / 4) < 0.03, '竖版海报应接近 3:4');

const landscape = choose({}, { family: 'z-image', hardware: hw(24, 16, 64), prompt: '16:9 横屏封面' });
assert(landscape.width > landscape.height, '16:9 必须宽于高');
assert(Math.abs(landscape.width / landscape.height - 16 / 9) < 0.05, '应保持 16:9 比例');

const explicitRatio = choose({}, { family: 'z-image', hardware: hw(24, 16, 64), prompt: '画一只猫', aspect: '9:16' });
assert(Math.abs(explicitRatio.width / explicitRatio.height - 9 / 16) < 0.03, '显式比例优先于提示词识别');

const cappedPortrait = choose({ imageMaxSide: 1280 }, { family: 'z-image', hardware: hw(24, 16, 64), prompt: '竖版海报' });
assert(Math.max(cappedPortrait.width, cappedPortrait.height) <= 1280, '最长边限制必须生效');
assert(Math.abs(cappedPortrait.width / cappedPortrait.height - 3 / 4) < 0.05, '限制最长边后比例不能被破坏');
console.log('image auto-size checks passed');
