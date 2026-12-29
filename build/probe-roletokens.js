const aux = require('D:/codeagent/pc/core/auxmodel');
const spec = require('D:/codeagent/pc/core/auxmodel');
const { DEFAULTS } = require('D:/codeagent/pc/core/settings-schema');
// 逐角色：“最大输出”设置能不能被角色取到
const roles = ['media','search','vision','asr','translate','coder','music'];
for (const r of roles) {
  const s = aux.ROLE_SPEC[r];
  if (!s || !s.maxKey) { console.log(r + '：这个角色没有单独的最大输出项'); continue; }
  const v = 777;
  const got = aux.roleMaxTokens({ [s.maxKey]: v }, r, 123);
  console.log(r + '（' + s.label + '）：设置 ' + v + ' → 取到 ' + got);
}
