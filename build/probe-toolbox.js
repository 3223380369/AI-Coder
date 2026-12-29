const tb=require('D:/codeagent/pc/core/toolbox.js');
const long=tb.prompt({toolPromptChars:0});
const short=tb.prompt({toolPromptChars:40});
console.log('不限 → '+long.length+' 字；每条截 40 → '+short.length+' 字');
console.log('样例（截 40）：'+short.split('\n').slice(0,2).join(' | ').slice(0,120));
