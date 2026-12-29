const store = require('D:/codeagent/pc/core/store.js');
const s = store.getSettings();
require('fs').writeFileSync('D:/codeagent/pc/tmp/fullcheck/mcp-backup.json', JSON.stringify({ mcpServers: s.mcpServers || '' }, null, 1));
console.log('原配置: ' + JSON.stringify(s.mcpServers || '（空）'));
