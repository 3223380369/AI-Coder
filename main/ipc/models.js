'use strict';
// 模型域 IPC：扫描、在线目录、下载、导入、档案、建议、目录增删、主模型/向量/重排服务的启停与自测。
// 从主进程入口整块迁出，注册方式与其它域模块一致；窗口与各服务句柄用 getter 传入，避免持有过期引用。

function registerModelsIpc(deps) {
  const {
    ipcMain, store, fs, path, shell, dialog, app,
    models, modelCatalog, modelCatalogRemote, modelDownload,
    modelDownloadDir, knownModelDirs, detectGpu, modelAdvisor, modelPlan,
    getWin, getChatSvc, getEmbedSvc, getRerankSvc,
    startChat, startEmbed, startRerank, ensureRerank,
  } = deps;

  let liveCatalogPacks = modelCatalog.PACKS;
  async function loadLiveCatalog(force) {
    const s = store.getSettings();
    const r = await modelCatalogRemote.load({
      url: s.modelCatalogUrl,
      ttlSec: s.modelCatalogTtlSec,
      timeoutMs: s.modelCatalogTimeoutSec,
      cacheDir: store.dirs().data,
      fallback: modelCatalog.PACKS,
      force: !!force,
    });
    liveCatalogPacks = r.packs;
    return r;
  }

  ipcMain.handle('models:scan', (e, dirs) => {
    try {
      const s = store.getSettings();
      return models.scanModels(dirs || s.modelDirs, { depth: s.modelScanDepth, limit: s.modelScanLimit });
    } catch (err) { return { error: err.message }; }
  });

  ipcMain.handle('models:catalog', async (e, opts) => {
    try {
      const s = store.getSettings();
      const dirs = Array.from(new Set((s.modelDirs || []).concat(knownModelDirs())));
      const cat = await loadLiveCatalog(!!(opts && opts.force));
      return {
        ok: true,
        dir: modelDownloadDir(),
        knownDirs: knownModelDirs(),
        packs: modelCatalog.listWith(cat.packs, dirs, fs),
        catalog: {
          source: cat.source,
          fetchedAt: cat.fetchedAt,
          digest: cat.digest,
          error: cat.error || '',
          cachePath: cat.cachePath || '',
          remoteCount: cat.remoteCount || 0,
          url: s.modelCatalogUrl || '',
        },
      };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:download', async (e, opts) => {
    const id = String((opts && opts.id) || '');
    const cat = await loadLiveCatalog(false);
    const pack = modelCatalog.findIn(cat.packs, id);
    if (!pack) return { ok: false, error: '模型包不存在：' + id };
    const dir = String((opts && opts.dir) || modelDownloadDir());
    if (modelDownload.isCanceled(id)) return { ok: false, error: '已取消' };
    modelDownload.begin(id);
    try {
      const r = await modelDownload.downloadPack({
        id, dir, pack,
        settings: store.getSettings(),
        emit: d => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('models:download', d); },
        shouldStop: () => modelDownload.isCanceled(id),
      });
      return Object.assign({ ok: true }, r);
    } catch (err) {
      return { ok: false, error: err.message, id };
    } finally {
      modelDownload.end(id);
    }
  });
  ipcMain.handle('models:downloadCancel', (e, id) => modelDownload.cancel(String(id || '')));
  ipcMain.handle('models:openDir', (e, dir) => {
    const p = String(dir || modelDownloadDir());
    try { fs.mkdirSync(p, { recursive: true }); shell.openPath(p); return { ok: true, dir: p }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:importKnown', () => {
    try {
      const s = store.getSettings();
      const known = knownModelDirs();
      if (!known.length) return { ok: false, error: '未发现常见模型目录，请用「添加模型目录」手选' };
      const dirs = Array.from(new Set((s.modelDirs || []).concat(known)));
      const saved = store.saveSettings({ modelDirs: dirs });
      return { ok: true, dirs: saved.modelDirs };
    } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('models:profile', (e, file) => {
    try {
      const p = file || store.getSettings().chatModel;
      if (!p || !fs.existsSync(p)) return { ok: false, error: '模型文件不存在' };
      return { ok: true, profile: models.modelProfile(p, models.hardware()) };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:advice', (e, opts) => {
    try {
      const s = store.getSettings();
      const dirs = Array.from(new Set((s.modelDirs || []).concat(knownModelDirs())));
      const list = models.scanModels(dirs, { depth: s.modelScanDepth, limit: s.modelScanLimit });
      const profile = (opts && opts.profile) || s.modelProfile || 'auto';
      const hardware = models.hardware();
      const gpu = detectGpu();
      const out = modelAdvisor.advise({ hardware, gpu, models: list, profile });
      // 2026-12 最新搭配：按本机预算动态从强到弱选，不做固定档位限制。
      try { out.latest = modelPlan.build({ hardware, gpu, models: list }); } catch (e) { out.latest = { ok: false, error: e.message }; }
      return out;
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:addDir', async () => {
    const r = await dialog.showOpenDialog(getWin(), { properties: ['openDirectory', 'multiSelections'] });
    if (r.canceled) return store.getSettings();
    const s = store.getSettings();
    const dirs = Array.from(new Set((s.modelDirs || []).concat(r.filePaths)));
    return store.saveSettings({ modelDirs: dirs });
  });
  ipcMain.handle('models:addFile', async () => {
    const r = await dialog.showOpenDialog(getWin(), { properties: ['openFile', 'multiSelections'], filters: [{ name: 'GGUF 模型', extensions: ['gguf'] }] });
    if (r.canceled) return store.getSettings();
    const s = store.getSettings();
    const dirs = Array.from(new Set((s.modelDirs || []).concat(r.filePaths)));
    return store.saveSettings({ modelDirs: dirs });
  });
  ipcMain.handle('models:discoverDefault', () => {
    // 不写死某个盘符：只扫描应用数据目录下的 models/，以及用户已添加的目录。
    const s = store.getSettings();
    const def = path.join(app.getPath('userData'), 'models');
    return models.scanModels(Array.from(new Set([def].concat(s.modelDirs || []))), { depth: s.modelScanDepth, limit: s.modelScanLimit });
  });
  ipcMain.handle('models:removeDir', (e, dir) => {
    const s = store.getSettings();
    return store.saveSettings({ modelDirs: (s.modelDirs || []).filter(x => x !== dir) });
  });
  ipcMain.handle('models:start', async (e, patch) => {
    try { return { ok: true, ...(await startChat(patch)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:stop', async () => { const svc = getChatSvc(); if (svc) await svc.stop(); return true; });
  ipcMain.handle('models:status', () => {
    const chat = getChatSvc(), embed = getEmbedSvc(), rerank = getRerankSvc();
    return { chat: chat ? chat.info() : null, embed: embed ? embed.info() : null, rerank: rerank ? rerank.info() : null, hardware: models.hardware() };
  });

  ipcMain.handle('models:embedStart', async (e, patch) => {
    try { return { ok: true, ...(await startEmbed(patch)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:embedStop', async () => { const svc = getEmbedSvc(); if (svc) await svc.stop(); return true; });
  ipcMain.handle('models:rerankStart', async (e, patch) => {
    try { return { ok: true, ...(await startRerank(patch)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:rerankStop', async () => { const svc = getRerankSvc(); if (svc) await svc.stop(); return true; });
  ipcMain.handle('models:rerankTest', async () => {
    try {
      const base = await ensureRerank();
      if (!base) return { ok: false, error: '本地重排未启用或没有配置模型' };
      const res = await fetch(base + '/rerank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: '本地模型工具调用',
          documents: ['llama.cpp 在本地运行 GGUF 模型并支持工具调用。', '今天适合去公园散步。'],
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      return { ok: true, base, result: data };
    } catch (err) { return { ok: false, error: err.message }; }
  });
}

module.exports = { registerModelsIpc };
