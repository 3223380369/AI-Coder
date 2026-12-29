'use strict';
const path = 'D:\\codeagent\\pc\\core\\';
const plan = require(path + 'model-plan.js');
const cat = require(path + 'model-catalog.js');

const cases = [
  { name: '手机 12G 内存 / 无独显', hardware: { memGB: 12, cpu: 'phone' }, gpu: null },
  { name: '老电脑 16G 内存 / 无独显', hardware: { memGB: 16 }, gpu: null },
  { name: '入门独显 16G 内存 / 8G 显存', hardware: { memGB: 16 }, gpu: { name: 'RTX 4060', vramGB: 8 } },
  { name: '主流 32G 内存 / 16G 显存', hardware: { memGB: 32 }, gpu: { name: 'RTX 4080', vramGB: 16 } },
  { name: '高性能 32G 内存 / 24G 显存', hardware: { memGB: 32 }, gpu: { name: 'RTX 4090', vramGB: 24 } },
  { name: '工作站 64G 内存 / 48G 显存', hardware: { memGB: 64 }, gpu: { name: 'RTX 6000', vramGB: 48 } },
  { name: '大工作站 128G 内存 / 80G 显存', hardware: { memGB: 128 }, gpu: { name: 'A100', vramGB: 80 } },
  { name: '不设上限 256G 内存 / 160G 显存', hardware: { memGB: 256 }, gpu: { name: 'H100', vramGB: 160 } },
];

for (const c of cases) {
  const r = plan.build({ hardware: c.hardware, gpu: c.gpu, models: [] });
  console.log('===== ' + c.name + '  档位: ' + r.tier + '  预算: ' + r.budgetGB + 'GB');
  for (const x of r.roles) console.log('  ' + x.title + ' -> ' + x.label + ' (' + x.memGB + 'GB)');
}
console.log('');
console.log('角色数: ' + plan.build({ hardware: { memGB: 16 }, gpu: null, models: [] }).roles.length);
console.log('下载包总数: ' + cat.PACKS.length);
console.log('翻译包: ' + cat.PACKS.filter(p => p.role === 'translate').map(p => p.title + ' ' + p.sizeGB + 'GB').join(' | '));
