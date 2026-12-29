const cat=require('D:/codeagent/pc/core/tool-catalog.js');
const tb=require('D:/codeagent/pc/core/toolbox.js');
const core=(cat.TOOL_SCHEMAS||[]).map(s=>s.function&&s.function.name).filter(Boolean);
const ext=tb.all().map(x=>x.name);
const all=[...new Set([...core,...ext])];
console.log('内置核心工具 '+core.length+' 个：'+core.join('、'));
console.log('扩展工具 '+ext.length+' 个');
console.log('去重合计 '+all.length+' 个');
