process.env.APPDATA = process.env.APPDATA || 'C:\\Users\\Administrator\\AppData\\Roaming';
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const sandbox = require('../core/sandbox');

const settings = Object.assign({}, store.getSettings(), {
  sandboxBlockNetwork: true,
  sandboxNetworkAsk: true,
});
const root = 'D:\\codeagent\\tmp\\p0-043-bridge';

const cases = [
  ['curl --version | head -1 && git --version && jq --version', '不该问'],
  ['curl -V', '不该问'],
  ['wget --version', '不该问'],
  ['curl -o a.html https://example.com', '该问'],
  ['curl --version https://example.com', '该问'],
  ['git clone https://github.com/x/y', '该问'],
  ['npm install', '该问'],
  ['curl', '该问'],
  ['echo hello', '不该问'],
];

for (const [cmd, expect] of cases) {
  const g = sandbox.guard(cmd, root, settings, {});
  const verdict = g.ok ? '放行' : (g.needsNetworkApproval ? '要问' : '拦死');
  const mark = verdict === expect ? '对' : '错';
  console.log(verdict + '（预期' + expect + '）' + mark + '  ← ' + cmd);
}
