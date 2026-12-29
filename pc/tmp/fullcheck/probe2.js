const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
(async () => {
  const r = await agent.execTool({ tool: 'media_probe', file: 'out/合成片核验.mp4' }, { workspace: 'D:/codeagent/pc/tmp/fullcheck/ws', runId: 'probe-' + Date.now() });
  return r.output;
})()
