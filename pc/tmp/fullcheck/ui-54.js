(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const card = document.getElementById('card-remote');
  const preset = Array.from(card.querySelectorAll('*')).find(e => (e.innerText || '').trim() === 'DeepSeek（deepseek-chat）' && e.children.length === 0);
  if (preset) { preset.click(); await sleep(1500); }
  const inputs = Array.from(card.querySelectorAll('input')).map(e => ({ 占位: e.placeholder || '', 值: (e.value || '').slice(0, 60) }));
  const sel = Array.from(card.querySelectorAll('select')).map(e => e.value);
  return { 预设可点: !!preset, 之后输入框: inputs, 下拉值: sel, 提示: Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean) };
})()
