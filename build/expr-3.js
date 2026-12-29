(async () => {
  const r = await window.api.invoke('workspace:set', 'D:/codeagent/smoke');
  return JSON.stringify(r).slice(0, 400);
})()
