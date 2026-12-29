(async () => {
  const api = window.api; const call = (c,p)=>api.invoke(c,p);
  const s0 = await call('settings:get');
  const out = [];
  try {
    await call('settings:save', Object.assign({}, s0, { localApi: true, apiPort: 18999, apiHost: '127.0.0.1', apiToken: 'test-token-123' }));
    const r = await call('localapi:start');
    out.push('启动返回=' + JSON.stringify(r).slice(0, 100));
    await new Promise(x => setTimeout(x, 1200));
    const noAuth = await fetch('http://127.0.0.1:18999/v1/models');
    out.push('不带口令访问状态=' + noAuth.status);
    const withAuth = await fetch('http://127.0.0.1:18999/v1/models', { headers: { Authorization: 'Bearer test-token-123' } });
    out.push('带对口令状态=' + withAuth.status);
    const wrong = await fetch('http://127.0.0.1:18999/v1/models', { headers: { Authorization: 'Bearer bad-token' } });
    out.push('带bad-token状态=' + wrong.status);
  } catch (e) {
    out.push('出错：' + String(e).slice(0, 120));
  } finally {
    try { await call('localapi:stop'); } catch (e) {}
    await call('settings:save', s0);
    out.push('已停止并恢复原设置');
  }
  return out.join(' | ');
})()

