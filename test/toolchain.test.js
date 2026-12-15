'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const toolchains = require('../core/toolchains');

function mkdir(p) { fs.mkdirSync(p, { recursive: true }); }
function touch(p) { mkdir(path.dirname(p)); fs.writeFileSync(p, ''); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-tc-'));
const java = process.platform === 'win32' ? 'java.exe' : 'java';
const aapt2 = process.platform === 'win32' ? 'aapt2.exe' : 'aapt2';
const adb = process.platform === 'win32' ? 'adb.exe' : 'adb';

const projectJdk = path.join(tmp, 'tools', 'jdk', 'jdk-17');
const sdk = path.join(tmp, 'sdk');
const gradleHome = path.join(tmp, 'gradle-cache');
touch(path.join(projectJdk, 'bin', java));
touch(path.join(sdk, 'build-tools', '35.0.0', aapt2));
touch(path.join(sdk, 'platforms', 'android-35', 'android.jar'));
touch(path.join(sdk, 'platform-tools', adb));
fs.writeFileSync(path.join(tmp, 'local.properties'), 'sdk.dir=' + sdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:') + '\n');
fs.writeFileSync(path.join(tmp, 'gradlew.bat'), '@echo off\n');

const auto = toolchains.resolve({ gradleUserHome: gradleHome }, tmp);
assert.ok(auto.jdk, '应自动发现工程内 JDK');
assert.strictEqual(auto.jdk.from, '工程内 JDK');
assert.ok(auto.sdk, '应读取 local.properties 的 sdk.dir');
assert.strictEqual(auto.sdk.from, 'local.properties');
assert.ok(auto.sdk.buildTools.includes('35.0.0'));
assert.ok(auto.sdk.platforms.includes('android-35'));
assert.strictEqual(auto.sdk.platformTools, true);
assert.ok(auto.env.JAVA_HOME, '应注入 JAVA_HOME');
assert.ok(auto.env.ANDROID_HOME, '应注入 ANDROID_HOME');
assert.ok(auto.env.ANDROID_SDK_ROOT, '应注入 ANDROID_SDK_ROOT');
assert.ok(auto.env.PATH.includes(path.join(projectJdk, 'bin')), 'PATH 应包含 JDK bin');
assert.ok(auto.env.PATH.includes(path.join(sdk, 'platform-tools')), 'PATH 应包含 platform-tools');
assert.ok(auto.env.GRADLE_USER_HOME, '应注入 GRADLE_USER_HOME');
assert.ok(auto.wrapper.endsWith('gradlew.bat'));

const missing = toolchains.resolve({}, path.join(tmp, 'empty'));
assert.strictEqual(missing.jdk, null);
assert.strictEqual(missing.sdk, null);
assert.ok(missing.warnings.length >= 2, '缺 JDK/SDK 时必须给出明确提示');

console.log('toolchain checks passed');
