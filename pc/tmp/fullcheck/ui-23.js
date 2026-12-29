(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  const items = Array.from(document.querySelectorAll('.side-session'));
  out.会话数 = items.length;
  out.前三条标题 = items.slice(0, 3).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 30));
  if (items[1]) { items[1].click(); await sleep(2000); }
  out.切换后选中标题 = (document.querySelector('.side-session.sel') || {}).innerText || '无';
  out.切换后对话气泡数 = document.querySelectorAll('.bubble').length;
  out.切换后首条气泡 = (document.querySelector('.bubble') || {}).innerText ? document.querySelector('.bubble').innerText.replace(/\s+/g, ' ').slice(0, 80) : '';
  // 找附件类入口
  out.文件输入框 = Array.from(document.querySelectorAll('input[type=file]')).map(e => ({ 接受: e.accept || '不限', 多选: e.multiple }));
  out.输入区按钮 = Array.from(document.querySelectorAll('.input-bar button, .composer button, .input-area button')).filter(e => e.offsetParent).map(e => (e.innerText || e.title || e.getAttribute('aria-label') || '').trim()).filter(Boolean);
  return out;
})()
