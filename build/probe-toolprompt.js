const c=require('D:/codeagent/pc/core/tool-catalog.js');
const long='请帮我写一个网页并部署，还要生成图片、视频、语音和文档，另外查一下最新资料并核对来源。';
const a=c.buildToolPrompt({toolPromptChars:120},long,[],null);
const b=c.buildToolPrompt({toolPromptChars:2000},long,[],null);
console.log('提示长度上限 120 → '+(a&&a.length||0)+' 字；2000 → '+(b&&b.length||0)+' 字');
const sch1=c.selectToolSchemas({toolSchemaLimit:5},'写代码');
const sch2=c.selectToolSchemas({toolSchemaLimit:0},'写代码');
console.log('工具说明上限 5 → '+((sch1&&sch1.length)||0)+' 个；0（不限）→ '+((sch2&&sch2.length)||0)+' 个');
