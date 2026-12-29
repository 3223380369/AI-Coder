const rf=require('D:/codeagent/pc/core/render-fetch.js');
console.log('不填镜像：'+JSON.stringify(rf.pullCandidates({})));
console.log('填两个镜像：'+JSON.stringify(rf.pullCandidates({renderFetchMirror:'docker.1ms.run, dockerproxy.net/'})));
console.log('最小字数：默认 '+rf.minChars({})+' / 设 500 → '+rf.minChars({renderFetchMinChars:500}));
console.log('超时：默认 '+rf.timeoutSec({})+' / 设 20 → '+rf.timeoutSec({renderFetchTimeoutSec:20}));
console.log('开关：不填 '+rf.enabled({})+' / 设开 '+rf.enabled({renderFetchEnabled:true}));
