// 直接算一遍本轮注入给模型的工具清单，确认翻译工具在不在里面
const fs = require('fs');
const APP = 'D:/codeagent/pc/dist/win-unpacked/resources/app';
const cat = require(APP + '/core/tool-catalog.js');
const toolbox = require(APP + '/core/toolbox.js');
const settings = JSON.parse(fs.readFileSync(process.env.APPDATA + '/AICoder/settings.json', 'utf8'));

const all = toolbox.schemas().map(s => s.function.name);
console.log('扩展工具总数：' + all.length);
console.log('扩展工具里有没有 translate_text：' + all.includes('translate_text'));

const q = '把「今天天气很好，适合出门散步」翻译成英文，用翻译工具。';
const picked = cat.selectToolSchemas(settings, q, [], null).map(s => s.function.name);
console.log('本轮注入条数：' + picked.length + '（上限设置 ' + settings.toolSchemaLimit + '）');
console.log('注入清单：' + picked.join('、'));
console.log('注入里有 translate_text：' + picked.includes('translate_text'));

// 再看一条明确的翻译诉求
const q2 = '翻译一下这段话';
const picked2 = cat.selectToolSchemas(settings, q2, [], null).map(s => s.function.name);
console.log('第二句有没有 translate_text：' + picked2.includes('translate_text'));
