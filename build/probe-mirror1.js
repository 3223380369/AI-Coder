const rf=require('D:/codeagent/pc/core/render-fetch.js');
console.log('默认镜像（不填设置）：'+JSON.stringify(rf.pullCandidates ? rf.pullCandidates({}) : '无此函数'));
