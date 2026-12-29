(() => {
  const names = ['图片','音视频','生成','录音','联网','知识库','改文件'];
  const btns = [...document.querySelectorAll('button')].filter(b => names.includes((b.innerText || '').trim()));
  return btns.map(b => ({
    文字: (b.innerText || '').trim(),
    提示: b.getAttribute('title') || b.getAttribute('aria-label') || '',
    数据: Object.fromEntries([...b.attributes].filter(a => a.name.startsWith('data-')).map(a => [a.name, a.value.slice(0, 30)])),
    类名: String(b.className || '')
  }));
})()
