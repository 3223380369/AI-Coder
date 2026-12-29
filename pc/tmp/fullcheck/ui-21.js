(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '浏览器');
  if (nav) nav.click(); await sleep(1500);
  const u = document.querySelector('.url-input');
  if (!u) return { 结果: '没有地址栏' };
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(u, 'https://cn.bing.com');
  u.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  u.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  await sleep(9000);
  const wv = document.querySelector('webview');
  return {
    地址栏值: u.value,
    有网页控件: !!wv,
    网页地址: wv ? wv.getURL ? wv.getURL() : wv.src : '',
    页面片段: document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)
  };
})()
