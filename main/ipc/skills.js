'use strict';

// 技能包：本地安装、查看、启停、卸载、导出。全部走本地文件，不联网。
// 安装来源是用户自己选的目录或单个说明文件，导入后只做静态解析，不执行技能里的脚本。

const fs = require('fs');
const path = require('path');
const skills = require('../../core/skill-pack');

module.exports = function registerSkillsIpc({ ipcMain, dialog, shell, store }) {
  ipcMain.handle('skills:list', async () => {
    try {
      return { ok: true, items: skills.list(), root: skills.root() };
    } catch (e) {
      return { ok: false, error: e.message, items: [] };
    }
  });

  ipcMain.handle('skills:read', async (e, req) => {
    const r = req || {};
    try {
      return skills.read(String(r.id || ''));
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('skills:pickAndInstall', async (e, req) => {
    const r = req || {};
    try {
      if (r.zip) {
        const zipped = await dialog.showOpenDialog({
          title: '选择技能压缩包（.zip，里面有 SKILL.md）',
          properties: ['openFile'],
          filters: [{ name: '技能压缩包', extensions: ['zip'] }],
        });
        if (zipped.canceled || !zipped.filePaths || !zipped.filePaths.length) return { ok: false, canceled: true };
        const z = zipped.filePaths[0];
        return Object.assign({ source: z }, skills.installFromZip(z, { overwrite: !!r.overwrite }));
      }
      const picked = await dialog.showOpenDialog({
        title: r.file ? '选择技能说明文件（SKILL.md 或单个 .md）' : '选择技能包目录（里面要有 SKILL.md）',
        properties: r.file ? ['openFile'] : ['openDirectory'],
        filters: r.file ? [{ name: '说明文件', extensions: ['md'] }] : undefined,
      });
      if (picked.canceled || !picked.filePaths || !picked.filePaths.length) return { ok: false, canceled: true };
      const target = picked.filePaths[0];
      const result = r.file
        ? skills.installFromFile(target, { overwrite: !!r.overwrite })
        : skills.installFromDir(target, { overwrite: !!r.overwrite });
      return Object.assign({ source: target }, result);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // 直接给路径安装：用于从工作区或已知目录批量导入，省去每次点选
  ipcMain.handle('skills:installPath', async (e, req) => {
    const r = req || {};
    const p = String(r.path || '').trim();
    if (!p) return { ok: false, error: '没有给路径' };
    try {
      const st = fs.statSync(p);
      const result = st.isDirectory()
        ? skills.installFromDir(p, { overwrite: !!r.overwrite })
        : skills.installFromFile(p, { overwrite: !!r.overwrite });
      return Object.assign({ source: p }, result);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('skills:enable', async (e, req) => {
    const r = req || {};
    try { return skills.setEnabled(String(r.id || ''), r.enabled !== false); } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('skills:remove', async (e, req) => {
    const r = req || {};
    try { return skills.remove(String(r.id || '')); } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('skills:export', async (e, req) => {
    const r = req || {};
    try {
      const picked = await dialog.showOpenDialog({ title: '导出到哪个目录', properties: ['openDirectory', 'createDirectory'] });
      if (picked.canceled || !picked.filePaths || !picked.filePaths.length) return { ok: false, canceled: true };
      return skills.exportTo(String(r.id || ''), picked.filePaths[0]);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('skills:exportZip', async (e, req) => {
    const r = req || {};
    try {
      const id = String(r.id || '').trim();
      if (!id) return { ok: false, error: '没有指定技能' };
      const picked = await dialog.showSaveDialog({
        title: '导出技能压缩包',
        defaultPath: id + '.zip',
        filters: [{ name: '压缩包', extensions: ['zip'] }],
      });
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      return skills.exportToZip(id, picked.filePath);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('skills:openRoot', async () => {
    try {
      const dir = skills.root();
      await shell.openPath(dir);
      return { ok: true, path: dir };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
};
