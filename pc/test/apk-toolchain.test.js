'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const apk = require('../tools/apk_build');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-apk-'));
  fs.writeFileSync(path.join(tmp, 'gradlew.bat'), '@echo off\n');
  const r = await apk.run({ dir: tmp }, { settings: { apkProjectDir: tmp }, workspace: tmp });
  assert.strictEqual(r.ok, false, '缺 JDK/SDK 时不能假装构建成功');
  assert.match(r.output, /JDK 17/, '必须明确指出缺 JDK');
  assert.match(r.output, /Android SDK/, '必须明确指出缺 SDK');
  console.log('apk toolchain guard checks passed');
})().catch(err => { console.error(err); process.exit(1); });
