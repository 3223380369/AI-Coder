// 模拟 runTurn 前半段，看前置翻译的每个判断条件到底哪一环没过去
const fs = require('fs');
const APP = 'D:/codeagent/pc/dist/win-unpacked/resources/app';
const cat = require(APP + '/core/tool-catalog.js');
const settings = JSON.parse(fs.readFileSync(process.env.APPDATA + '/AICoder/settings.json', 'utf8'));

const userText = '把「今天天气很好，适合出门散步」翻译成英文，用翻译工具。';

const schemas = cat.selectToolSchemas(settings, userText, [], null);
const coreNames = new Set(cat.TOOL_SCHEMAS.map(s => s.function.name));
const extraNames = new Set(schemas.map(s => s.function.name).filter(n => !coreNames.has(n)));
console.log('1 扩展工具里有翻译：' + extraNames.has('translate_text'));

const agentMode = !/^(你好|您好|hi|hello)/i.test(userText);
console.log('2 会走智能体模式：' + agentMode);

const ask = agentMode && /翻译|译成|译为|翻成|中译英|英译中|translate/i.test(userText) && extraNames.has('translate_text');
console.log('3 翻译强约束命中：' + ask);

console.log('4 配了翻译模型：' + JSON.stringify(String(settings.translateModel || '')));
console.log('5 模型文件存在：' + fs.existsSync(String(settings.translateModel || '')));

const quoted = /[「“"'’']([\s\S]{2,3000}?)[」”"'‘’]/.exec(userText);
console.log('6 引号抽取：' + JSON.stringify(quoted && quoted[1]));

const goal = /(?:翻译|译|翻)\s*(?:成|为|到)\s*([A-Za-z\u4e00-\u9fa5]{1,10})/.exec(userText);
console.log('7 目标语言：' + JSON.stringify(goal && goal[1]));
