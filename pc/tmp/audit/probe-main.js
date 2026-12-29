(() => {
  const txt = el => (el ? (el.innerText || el.textContent || '').trim() : '');
  const out = {
    标题: document.title,
    版本: (document.querySelector('.ver, #ver, .version') || {}).innerText || '',
    窗口: { 宽: window.innerWidth, 高: window.innerHeight, 缩放: window.devicePixelRatio },
    侧栏按钮: [...document.querySelectorAll('.nav-btn')].map(e => txt(e)),
    视图: [...document.querySelectorAll('.view-tab')].map(e => txt(e)),
    页面容器: [...document.querySelectorAll('[id$="-page"], .page')].map(e => ({ id: e.id, 显示: getComputedStyle(e).display })),
    面板数量: document.querySelectorAll('.panel').length,
    按钮总数: document.querySelectorAll('button').length,
    输入框总数: document.querySelectorAll('input,textarea,select').length,
    当前可见的大区块: [...document.querySelectorAll('section,main,aside')].filter(e => e.offsetParent !== null).map(e => ({ id: e.id, cls: String(e.className).slice(0, 40), 文字: txt(e).slice(0, 30) })).slice(0, 20)
  };
  return JSON.stringify(out, null, 1);
})()
