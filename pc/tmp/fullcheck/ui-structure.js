(async () => {
  const q = (s) => Array.from(document.querySelectorAll(s));
  const txt = (e) => (e.innerText || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 30);
  return {
    导航: q('.nav-btn').map(e => txt(e)),
    输入区按钮: q('.chip, .small-btn, .send-btn, .tool-btn, .attach-btn, .icon-btn').map(e => ({ 类: e.className, 文字: txt(e), 开: e.classList.contains('on') })),
    输入框: q('textarea, input[type=text], input:not([type])').map(e => ({ 类: e.className, 占位: e.placeholder || '' })).slice(0, 12),
    弹窗可见: q('.modal-card').filter(e => e.offsetParent !== null).map(e => txt(e).slice(0, 40)),
    右下角版本: (document.body.innerText.match(/v\d+\.\d+\.\d+/) || [''])[0]
  };
})()
