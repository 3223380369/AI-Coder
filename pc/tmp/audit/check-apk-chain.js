'use strict';
// 直接跑工具链检测，看补全后的报告是否准确。
const tc = require('D:/codeagent/pc/core/toolchains.js');
const settings = { jdkHome: 'E:\\android-toolchain\\jdk-17.0.21.1+2', androidSdkDir: 'D:/codeagent/sdk' };
tc.report(settings, 'D:/codeagent').then(r => {
  console.log('整体可用：' + r.ok);
  console.log(r.output);
  console.log('\n缺失清单：' + (r.data.missing.length ? r.data.missing.join('；') : '无'));
}).catch(e => console.log('异常 ' + e.message));
