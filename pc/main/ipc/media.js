'use strict';

// 音视频 IPC：转写、TTS、探测、抽帧、合成、AI 分镜视频。
// 媒体引擎与工作区/设置通过参数注入，主进程只负责注册。
module.exports = function registerMediaIpc({ ipcMain, media, toolbox, store, dialog, getWin, fs, path, getDataDir }) {
  ipcMain.handle('media:transcribe', async (e, p) => {
    try {
      const win = getWin();
      const send = (text) => { if (win && !win.isDestroyed()) win.webContents.send('media:progress', { file: path.basename(String(p || '')), text }); };
      const r = await media.transcribe(p, { onProgress: send });
      const dir = path.join(getDataDir(), 'transcripts');
      try {
        fs.mkdirSync(dir, { recursive: true });
        const base = path.basename(String(p || 'media')).replace(/\.[^.]+$/, '');
        fs.writeFileSync(path.join(dir, base + '-' + Date.now() + '.txt'), r.text, 'utf8');
      } catch (_) {}
      return r;
    } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('dialog:mediaAction', async () => {
    const r = await dialog.showMessageBox(getWin(), {
      type: 'question',
      title: '本地音视频工具',
      message: '要做什么？（全部离线，不上传）',
      buttons: ['文字转语音', '图片+文字生成视频', '视频抽帧', '查看媒体信息', 'AI 分镜视频（文生图+旁白）', '取消'],
      cancelId: 5, defaultId: 0, noLink: true
    });
    return r.response;
  });
  ipcMain.handle('media:tts', async (e, text, outFile, opts) => {
    try { return await media.tts(text, outFile, Object.assign({}, opts || {}, { settings: store.getSettings() })); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:probe', async (e, p) => {
    try { return await media.probe(p); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:frames', async (e, p, dir, opts) => {
    try {
      return await media.extractFrames(p, dir, opts || {});
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:makeVideo', async (e, image, audio, outFile, opts) => {
    try { return await media.makeVideo(image, audio, outFile, opts || {}); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:narrationVideo', async (e, text, image, outFile, opts) => {
    try { return await media.narrationVideo(text, image, outFile, opts || {}); } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('media:aiVideo', async (e, payload) => {
    try {
      const s = store.getSettings();
      const ws = store.workspace();
      const stamp = Date.now();
      const innerOut = 'out/video-ai-' + stamp + '.mp4';
      const r = await toolbox.run('video_generate', Object.assign({}, payload || {}, { out: innerOut }), {
        workspace: ws,
        settings: s,
      });
      if (!r || !r.ok) return { ok: false, error: (r && r.output) || 'video_generate 工具未加载' };
      let file = path.join(ws, innerOut);
      const wanted = String((payload && payload.out) || '').trim();
      if (wanted) {
        try {
          fs.mkdirSync(path.dirname(wanted), { recursive: true });
          if (path.resolve(wanted) !== path.resolve(file)) fs.copyFileSync(file, wanted);
          file = wanted;
        } catch (err) { return { ok: false, error: '复制视频失败：' + err.message }; }
      }
      return { ok: true, file, bytes: fs.statSync(file).size, output: r.output };
    } catch (err) { return { ok: false, error: err.message }; }
  });
};
