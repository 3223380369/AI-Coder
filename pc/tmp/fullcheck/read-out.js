(() => {
  const out = document.getElementById('renderFetchOut');
  return JSON.stringify({ 输出区: out ? (out.innerText || out.textContent || '').trim() : '找不到输出区' });
})()
