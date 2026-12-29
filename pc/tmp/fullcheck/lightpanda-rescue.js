'use strict';
// 验证研究链里的兜底逻辑：正文太短时会不会自动顶上去，够用时会不会跳过。
const rf = require('D:/codeagent/pc/core/render-fetch.js');
const settings = { renderFetchEnabled: true, renderFetchImage: 'lightpanda/browser:nightly', renderFetchTimeoutSec: 90, renderFetchMinChars: 600, sandboxContainerBackend: 'auto' };

(async () => {
  const short = await rf.rescue('https://quotes.toscrape.com/js/', '只抓到一句半', { settings });
  console.log('正文很短时:', JSON.stringify({ ok: short.ok, from: short.from, to: short.to, image: short.image }));

  const long = 'x'.repeat(900);
  const skip = await rf.rescue('https://quotes.toscrape.com/js/', long, { settings });
  console.log('正文够长时:', JSON.stringify(skip));

  const off = await rf.rescue('https://quotes.toscrape.com/js/', '短', { settings: Object.assign({}, settings, { renderFetchEnabled: false }) });
  console.log('开关关闭时:', JSON.stringify(off));
})().catch(e => console.log('脚本异常', e && e.message));
