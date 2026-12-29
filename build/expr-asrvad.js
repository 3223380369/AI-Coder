(async () => {
  const api = window.api; const call = (c,p)=>api.invoke(c,p);
  document.querySelector('.nav-btn[data-view="settings"]').click();
  await new Promise(r=>setTimeout(r,500));
  const s0 = await call('settings:get');
  const cb = document.querySelector('#setAsrLocalVad');
  const out = ['语音分段开关初始=' + s0.asrLocalVad + '，控件存在=' + !!cb];
  if (cb) {
    cb.checked = !cb.checked;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#btnSaveSettings').click();
    await new Promise(r=>setTimeout(r,1500));
    const s1 = await call('settings:get');
    out.push('点了开关并保存后程序内=' + s1.asrLocalVad + '（说明开关真的写进去了）');
    cb.checked = s0.asrLocalVad;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#btnSaveSettings').click();
    await new Promise(r=>setTimeout(r,1200));
    const s2 = await call('settings:get');
    out.push('恢复后=' + s2.asrLocalVad);
  }
  const rb = document.querySelector('#setReasoningBudget');
  out.push('思考预算控件存在=' + !!rb + (rb ? ('，当前值=' + rb.value) : ''));
  return out.join(' | ');
})()
