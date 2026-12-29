(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  // 点开文件树里的 index.html
  const item = Array.from(document.querySelectorAll('.file-item, .file-tree *')).find(e => (e.innerText || '').trim().startsWith('index.html'));
  if (item) { item.click(); await sleep(1500); }
  const ed = document.querySelector('.editor, #editor, textarea.code, .code-area, .monaco-editor');
  out.打开文件 = ed ? (ed.innerText || ed.value || '').replace(/\s+/g, ' ').slice(0, 200) : '没找到编辑器';
  out.编辑器类 = ed ? ed.className : '';

  // 运行命令
  const runCmd = Array.from(document.querySelectorAll('.small-btn, button')).find(e => (e.innerText || '').trim() === '运行命令');
  if (runCmd) { runCmd.click(); await sleep(1200); }
  const inputs = Array.from(document.querySelectorAll('input, textarea')).filter(e => e.offsetParent !== null).map(e => ({ 占位: e.placeholder || '', 类: e.className }));
  out.点运行命令后可见输入框 = inputs;
  out.点运行命令后页面片段 = document.body.innerText.replace(/\s+/g, ' ').slice(0, 300);
  return out;
})()
