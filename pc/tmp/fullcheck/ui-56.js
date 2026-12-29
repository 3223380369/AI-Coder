(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const card = document.getElementById('card-remote');
  const sels = Array.from(card.querySelectorAll('select'));
  const preset = sels[0];
  const opts = Array.from(preset.options).map(o => ({ 值: o.value, 文: o.textContent.trim() }));
  preset.value = preset.options[1].value;
  preset.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(1200);
  const inputs = Array.from(card.querySelectorAll('input')).map(e => (e.value || ''));
  return { 选项: opts, 选后输入框: inputs, 提示: Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean).slice(-2) };
})()
