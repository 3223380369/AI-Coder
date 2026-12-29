'use strict';
const base = 'D:\\codeagent\\pc\\core\\';
const adv = require(base + 'model-advisor.js');

function show(tag, models) {
  const r = adv.advise({ hardware: { memGB: 16, cpu: 'test' }, gpu: null, models: models });
  const t = (r.special || []).find(x => x.key === 'translate');
  console.log('--- ' + tag);
  console.log('  翻译引擎: ' + t.engine + ' | 模型: ' + t.model + ' | 状态: ' + t.status);
  console.log('  说明: ' + t.reason);
  console.log('  下载: ' + t.downloadUrl);
  console.log('  写回设置 translateEngine: ' + (r.patch ? r.patch.translateEngine : '(无 patch)'));
}

show('没装专用翻译模型', []);
show('装好 Hy-MT3-1.8B', [{ name: 'Hy-MT3-1.8B-Q4_K_M.gguf', path: 'D:\\models\\Hy-MT3-1.8B-Q4_K_M.gguf', size: 1348432160 }]);
