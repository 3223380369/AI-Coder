// 看这轮到底用了哪些来源，以及联网检索的明细
(async () => {
  const bubs = [...document.querySelectorAll('#messages .msg')];
  const last = bubs[bubs.length - 1];
  const srcs = last ? [...last.querySelectorAll('.src')].map(x => x.textContent.trim()) : [];
  const chip = last ? [...last.querySelectorAll('.tool-chip')].map(x => x.textContent.trim()).slice(0, 8) : [];
  const lines = last ? [...last.querySelectorAll('.trajectory-row')].map(x => x.textContent.trim().slice(0, 90)).slice(0, 12) : [];
  return { 来源: srcs, 标签: chip, 轨迹: lines, 正文尾: last ? String(last.textContent || '').slice(-260) : '' };
})()
