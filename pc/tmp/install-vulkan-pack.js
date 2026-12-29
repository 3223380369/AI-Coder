'use strict';
const packs = require('../core/engine-packs');
(async () => {
  const st = packs.list({});
  console.log('显卡：' + JSON.stringify(st.gpu));
  try {
    const r = await packs.install('vulkan-b13412', {}, {
      onProgress: p => {
        if (p.phase === 'download' || p.phase === 'done' || p.phase === 'extract') {
          console.log(p.phase + ' ' + (p.percent ?? 0) + '% ' + (p.file || ''));
        }
      },
    });
    console.log('安装结果：' + JSON.stringify(r));
  } catch (e) {
    console.error('安装失败：' + (e && e.message ? e.message : e));
    process.exit(1);
  }
})();
