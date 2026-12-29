const store = require('../core/store');
store.init({ getPath: () => 'C:\\Users\\Administrator\\AppData\\Roaming' });
const s = store.getSettings();
const rm = require('../core/role-matrix');
const r = rm.list(s);
for (const x of r.roles) {
  console.log([x.id, x.title, x.status, x.model || '', x.reason || ''].join(' | '));
}
console.log(JSON.stringify(r.counts));
