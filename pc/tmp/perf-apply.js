(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const log = [];
  const un = document.querySelector('#btnUnloadModel');
  if (un) { un.click(); log.push('已点卸载'); await sleep(4000); }
  const setV = (id, v) => {
    const el = document.querySelector('#' + id);
    if (!el) { log.push('缺控件 ' + id); return false; }
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    log.push(id + ' → ' + el.value);
    return true;
  };
  setV('setThreads', '4');
  setV('setCtx', '8192');
  await sleep(400);
  const sv = document.querySelector('#btnSaveSettings');
  if (sv) { sv.click(); log.push('已点保存'); await sleep(2500); }
  const ld = document.querySelector('#btnLoadModel');
  if (ld) { ld.click(); log.push('已点加载'); }
  return JSON.stringify(log);
})()
