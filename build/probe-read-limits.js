// 读取上限、分页字数、索引文件数、索引超时、单次批量编辑上限、项目地图预算
const fs = require('fs');
const path = require('path');
const WS = 'D:/codeagent/build/limittest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

const docExtract = require('D:/codeagent/pc/tools/document_extract.js');
const multiEdit = require('D:/codeagent/pc/tools/multi_edit.js');
const projectIndex = require('D:/codeagent/pc/tools/project_index.js');

(async () => {
  // 一、单文件读取上限：造一个 2MB 的文本，上限设 1MB 应被拒
  fs.writeFileSync(path.join(WS, '大文件.txt'), '啊'.repeat(700000));
  let r = await docExtract.run({ path: '大文件.txt' }, { settings: { readCapMb: 1 }, workspace: WS });
  console.log('读取上限 1MB 对 2MB 文件 → ' + (r.ok ? '读了（不符合预期）' : String(r.output).slice(0, 40)));
  r = await docExtract.run({ path: '大文件.txt' }, { settings: { readCapMb: 0 }, workspace: WS });
  console.log('上限设 0（不限）→ ' + (r.ok ? '读了，正文约 ' + String(r.output).length + ' 字' : '仍被拒：' + String(r.output).slice(0, 40)));

  // 二、批量编辑条数上限：一次改 5 处，上限设 2 应被拒
  fs.writeFileSync(path.join(WS, '改我.txt'), '一二三四五');
  const edits = [['一', '壹'], ['二', '贰'], ['三', '叁'], ['四', '肆'], ['五', '伍']].map(([a, b]) => ({ old: a, new: b }));
  r = await multiEdit.run({ path: '改我.txt', edits }, { settings: { multiEditMaxOps: 2 }, workspace: WS });
  console.log('批量编辑上限 2 对 5 处 → ' + (r.ok ? '改了（不符合预期）' : String(r.output).slice(0, 40)));
  r = await multiEdit.run({ path: '改我.txt', edits }, { settings: { multiEditMaxOps: 10 }, workspace: WS });
  console.log('上限设 10 → ' + (r.ok ? '改成功，现在内容 ' + fs.readFileSync(path.join(WS, '改我.txt'), 'utf8') : '失败'));

  // 三、索引文件数上限：造 5 个源码文件，上限设 2
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(WS, 'f' + i + '.js'), 'function f' + i + '(){}\n');
  r = await projectIndex.run({}, { settings: { codeMaxFiles: 2, codeIndexTimeoutSec: 30 }, workspace: WS });
  const filesLine = String(r.output).split('\n').filter(x => /文件/.test(x)).slice(0, 2).join('；');
  console.log('索引上限 2 → ' + (r.ok ? '完成；' + filesLine : '失败：' + String(r.output).slice(0, 40)));

  // 四、索引超时：设 0.001 分钟级别做不到，用 1 秒 + 大目录，看是否报超时或照常完成
  r = await projectIndex.run({}, { settings: { codeMaxFiles: 500, codeIndexTimeoutSec: 1 }, workspace: 'D:/codeagent/pc' });
  console.log('索引超时 1 秒跑大工程 → ' + (r.ok ? '正常完成（文件不多于限额时可能来不及触发）' : '报错：' + String(r.output).slice(0, 60)));

  // 五、项目地图预算：设 500 与设 20000 的输出长度对比
  const a = await projectIndex.run({ map: true }, { settings: { repoMapBudget: 500, codeMaxFiles: 500 }, workspace: 'D:/codeagent/pc' });
  const b = await projectIndex.run({ map: true }, { settings: { repoMapBudget: 20000, codeMaxFiles: 500 }, workspace: 'D:/codeagent/pc' });
  console.log('地图预算 500 → 输出 ' + String(a.output).length + ' 字；预算 20000 → ' + String(b.output).length + ' 字');
})();
