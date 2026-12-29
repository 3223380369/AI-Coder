(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  out.工作区路径 = (document.getElementById('workspacePath') || {}).innerText || '';
  const url = document.getElementById('bUrl');
  const go = document.getElementById('bGo');
  url.value = 'https://www.baidu.com';
  url.dispatchEvent(new Event('input', { bubbles: true }));
  go.click();
  await sleep(6000);
  out.状态栏 = (document.getElementById('browserStatus') || {}).innerText || '';
  out.地址栏 = url.value;
  const host = document.getElementById('webviewHost');
  out.宿主内容 = host ? host.innerHTML.slice(0, 300) : '无';
  const wv = host ? host.querySelector('webview') : null;
  if (wv) {
    try { out.网页标题 = await wv.executeJavaScript('document.title'); } catch (e) { out.网页标题 = '读取失败：' + e.message; }
    try { out.网页正文长度 = await wv.executeJavaScript('document.body ? document.body.innerText.length : 0'); } catch (e) { out.网页正文长度 = '读取失败：' + e.message; }
  }
  return JSON.stringify(out, null, 1);
})()
