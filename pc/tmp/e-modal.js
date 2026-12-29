(() => {
  const out = {};
  const modals = [...document.querySelectorAll('div, section')].filter(e => e.offsetParent !== null && /请求收据|文件检查点/.test((e.innerText || '').slice(0, 40)));
  const m = modals.sort((a, b) => a.innerText.length - b.innerText.length)[0];
  if (!m) return { 找到: false };
  out.类名 = String(m.className || '');
  out.父层类名 = String(m.parentElement.className || '');
  out.内部按钮 = [...m.querySelectorAll('button')].map(b => ({ 文字: (b.innerText || '').trim().slice(0, 10), 类名: String(b.className || '').slice(0, 40) }));
  const mask = m.parentElement;
  out.遮罩可点 = mask === document.body ? 'body' : String(mask.className || mask.tagName);
  return out;
})()
