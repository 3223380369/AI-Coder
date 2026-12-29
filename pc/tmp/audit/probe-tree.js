(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const tree = document.getElementById('fileTree');
  const items = [...tree.querySelectorAll('*')].filter(e => e.children.length === 0 && (e.innerText || '').trim());
  const out = { 文件树条目数: items.length, 前十个: items.slice(0, 10).map(e => (e.innerText || '').trim().slice(0, 30)) };
  const ed = document.getElementById('editor');
  out.编辑器类型 = ed ? ed.tagName + ' / ' + String(ed.className).slice(0, 40) : '无';
  out.编辑器当前内容 = ed ? String(ed.value || ed.innerText || '').slice(0, 120) : '';
  return JSON.stringify(out, null, 1);
})()
