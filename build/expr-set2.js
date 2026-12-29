(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const add = await window.api.invoke('kb:addText', { title: '探针橘猫喂养', text: '橘猫的喂养要点：幼猫每天喂四次，成年猫每天喂两次，每次约六十克猫粮，饮水要常备，每周梳毛三次。' });
  await wait(4000);
  const hits = await window.api.invoke('kb:search', '猫一天喂几次');
  return {
    加资料: add && add.ok ? '成功' : add,
    门槛0点9时命中条数: (hits || []).length,
    命中明细: (hits || []).map(h => h.doc.title + ' ' + Math.round((h.score || 0) * 100) / 100),
  };
})()
