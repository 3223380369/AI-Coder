const store = require("../core/store");
store.init({ getPath: () => process.env.APPDATA });
const t = require("../tools/sandbox_repair");
(async () => {
  const r = await t.run({ packages: ["curl"] }, { settings: store.getSettings() });
  console.log(r.output);
})();
