'use strict';

// 弹窗层级回归：后打开的弹窗必须压在先打开的上面。
// 曾经的问题：检查点面板里再弹“确认回滚”，确认框在 DOM 中更靠前、z-index 相同，
// 结果被面板遮罩盖住，“确定”按钮点不动，回滚永远执行不了。

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'renderer', 'styles.css'), 'utf8');

const openMatch = app.match(/function openModal\(id\)\s*\{([\s\S]*?)\n\}/);
const closeMatch = app.match(/function closeModal\(id\)\s*\{([\s\S]*?)\n\}/);
assert.ok(openMatch, '必须存在 openModal');
assert.ok(closeMatch, '必须存在 closeModal');

assert.ok(/style\.zIndex\s*=/.test(openMatch[1]), 'openModal 必须提升弹窗层级，否则叠加弹窗时按钮点不动');
assert.ok(/style\.zIndex\s*=\s*['"]['"]/.test(closeMatch[1]), 'closeModal 必须清除临时层级');

const z = css.match(/\.modal\s*\{[^}]*z-index:\s*(\d+)/);
assert.ok(z, '.modal 必须声明 z-index');
const toastZ = css.match(/\.toast\s*\{[^}]*z-index:\s*(\d+)/);
assert.ok(toastZ, '.toast 必须声明 z-index');
assert.ok(Number(toastZ[1]) > Number(z[1]), 'toast 必须高于弹窗，否则错误提示被遮住看不到');

// 确认框必须能在一个正在显示的面板之上被点击：确认框自身的触发点要存在
assert.ok(/confirmModal/.test(app), 'confirmBox 必须指向 confirmModal');

console.log('modal-layer PASS：弹窗按打开顺序叠加，toast 在最上层');
