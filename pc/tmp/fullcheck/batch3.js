const fs = require('fs');
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'verify3-' + Date.now() };
const store = require('D:/codeagent/pc/core/store.js');
console.log('执行开关当前值 allowCodeExec = ' + store.getSettings().allowCodeExec);
function cap(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 120000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 300) };
}
(async () => {
  const out = [];
  out.push(await call('发网络请求', { tool: 'http_request', url: 'https://cn.bing.com', method: 'GET', timeout_ms: 20000 }));
  out.push(await call('网站安全体检', { tool: 'http_audit', url: 'https://www.baidu.com' }, 60000));
  out.push(await call('下载文件', { tool: 'download_file', url: 'https://www.baidu.com/robots.txt', path: '下载样本.txt', max_mb: 1 }, 60000));
  out.push(await call('联网搜索', { tool: 'search_web', query: 'AI码匠 本地模型工具箱' }, 120000));
  out.push(await call('读网页正文', { tool: 'fetch_url', url: 'https://www.baidu.com' }, 60000));
  out.push(await call('网页截图', { tool: 'web_render', target: '核验页.html', width: 900, height: 500 }, 120000));
  out.push(await call('网页交互自测', { tool: 'web_autotest', target: '核验页.html', steps: [{ action: 'click', selector: '#b' }, { action: 'read', selector: '#r' }] }, 150000));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch3.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 240));
})();
