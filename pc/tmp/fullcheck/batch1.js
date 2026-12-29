const fs = require('fs');
const path = require('path');
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, settings: {}, runId: 'verify-' + Date.now() };

function ls() { try { return fs.readdirSync(WS).join(','); } catch (e) { return ''; } }
function cap(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; }

async function call(label, tool, timeoutMs) {
  const before = ls();
  const t0 = Date.now();
  let r;
  try {
    r = await Promise.race([
      agent.execTool(tool, ctx),
      new Promise((_, rej) => setTimeout(() => rej(new Error('超时')), timeoutMs || 90000)),
    ]);
  } catch (e) {
    r = { ok: false, output: '异常：' + e.message };
  }
  const after = ls();
  const added = after.split(',').filter(x => x && !before.split(',').includes(x));
  return {
    项: label,
    工具: tool.tool,
    成功: !!(r && r.ok),
    秒: Math.round((Date.now() - t0) / 100) / 10,
    输出: cap(r && r.output, 260),
    新文件: added.join(',') || ''
  };
}

(async () => {
  const list = [];
  list.push(await call('写文件', { tool: 'write_file', path: '核对新建.txt', content: '第一行\r\n第二行 needle-2026' }));
  list.push(await call('读文件', { tool: 'read_file', path: '说明.txt' }));
  list.push(await call('列目录', { tool: 'list_dir', path: '.' }));
  list.push(await call('按名找文件', { tool: 'glob_files', pattern: '**/*.txt' }));
  list.push(await call('按内容搜', { tool: 'grep_files', pattern: 'needle-2026' }));
  list.push(await call('文件信息', { tool: 'file_info', path: '样图.png', hash: true }));
  list.push(await call('精确替换', { tool: 'edit_file', path: '核对新建.txt', old: '第一行', new: '第一行已改' }));
  list.push(await call('按行改', { tool: 'apply_patch', path: '示例.js', start_line: 1, end_line: 1, content: 'function 求和(a, b) { return a + b + 0; }' }));
  list.push(await call('批量改', { tool: 'multi_edit', edits: [{ path: '示例.py', old: '你好', new: '您好' }] }));
  list.push(await call('移动改名', { tool: 'move_file', from: '核对新建.txt', to: '改名后.txt' }));
  list.push(await call('代码结构', { tool: 'code_outline', path: '示例.js' }));
  list.push(await call('项目地图', { tool: 'project_index' }));
  list.push(await call('依赖审计', { tool: 'dependency_audit', path: 'package.json' }, 120000));
  list.push(await call('安全审计', { tool: 'security_audit', path: '.' }, 120000));
  list.push(await call('图片结构', { tool: 'binary_inspect', path: '样图.png' }));
  list.push(await call('设计规范', { tool: 'design_guide' }));
  list.push(await call('文档抽取-文档', { tool: 'document_extract', path: '测试文档.docx' }));
  list.push(await call('文档抽取-表格', { tool: 'document_extract', path: '测试表格.xlsx' }));
  list.push(await call('文档抽取-幻灯', { tool: 'document_extract', path: '测试幻灯.pptx' }));
  list.push(await call('文档抽取-版式文件', { tool: 'document_extract', path: '中文样本.pdf' }));
  list.push(await call('媒体探测', { tool: 'media_probe', path: '样片.mp4' }));
  list.push(await call('跑命令', { tool: 'run_command', command: 'node -v && echo 核验通过' }, 120000));
  list.push(await call('跑代码', { tool: 'run_code', lang: 'node', code: 'console.log("代码执行正常", 6*7)' }, 120000));
  list.push(await call('跑项目', { tool: 'run_project', cwd: '.', command: 'node -e "console.log(1+1)"' }, 150000));
  list.push(await call('跑测试', { tool: 'run_tests', cwd: '.', command: 'node -e "console.log(2+2)"' }, 150000));
  list.push(await call('环境体检', { tool: 'sandbox_doctor' }, 180000));
  list.push(await call('删文件', { tool: 'delete_file', path: '改名后.txt' }));

  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch1.json', JSON.stringify(list, null, 1));
  for (const r of list) {
    console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 150));
  }
  console.log('\n合计 ' + list.length + ' 项，通过 ' + list.filter(x => x.成功).length + ' 项');
})();
