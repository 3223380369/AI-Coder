(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const readModal = async (btnId, modalId, label) => {
    const btn = document.getElementById(btnId);
    if (btn) btn.click();
    await sleep(2000);
    const m = document.getElementById(modalId);
    out[label] = m ? (m.innerText || '').trim().slice(0, 400) : '找不到面板';
    const close = m ? m.querySelector('[data-close]') : null;
    if (close) close.click();
    await sleep(400);
  };
  await readModal('btnCheckpoints', 'checkpointModal', '检查点面板');
  await readModal('btnReceipts', 'receiptModal', '收据面板');
  return JSON.stringify(out, null, 1);
})()
