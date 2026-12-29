(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const pill = document.querySelector('.model-pill');
  if (pill) { pill.click(); await sleep(1500); }
  const cards = Array.from(document.querySelectorAll('.modal-card')).filter(e => e.offsetParent);
  const btns = Array.from(document.querySelectorAll('button')).filter(e => e.offsetParent && /加载|启动/.test(e.innerText || '')).map(e => (e.innerText || '').trim());
  return {
    弹层: cards.map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 300)),
    含加载按钮: btns.slice(0, 12)
  };
})()
