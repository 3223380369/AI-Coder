// 设置表单：字段回填、保存收集、思考参数与图片尺寸联动集中在这里。
// 这里只读 DOM 和 state，不负责持久化；保存仍由 app.js 调用 settings:save。
function createSettingsForm({ $, state, gpuBackend, onAfterFill }) {
const THINKING_EFFORT_LABELS = { default: '模型默认', minimal: '极简', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最大' };

function updateThinkingControls(profile, rec) {
  const preset = ($('#setThinkingBudgetPreset') && $('#setThinkingBudgetPreset').value) || 'auto';
  const custom = $('#reasoningBudgetCustomRow');
  if (custom) custom.style.display = preset === 'custom' ? '' : 'none';
  const hint = $('#thinkingBudgetHint');
  if (hint) {
    const labels = { off: '0（关闭）', minimal: '256', low: '1024', medium: '2048', high: '4096', xhigh: '8192', max: '-1（不限）', custom: '使用右侧数值' };
    hint.textContent = preset === 'auto'
      ? (rec && Number(rec.budget) >= 0 ? '自动推荐 ' + rec.budget + ' tokens；简单问答自动 0' : '选择主模型后显示推荐值')
      : (labels[preset] || preset);
  }
  const effort = $('#setReasoningEffort');
  const effortHint = $('#thinkingEffortHint');
  if (effort) {
    const levels = profile && profile.supportsEffort ? (profile.effortLevels || ['default']) : ['default'];
    const cur = effort.value || 'default';
    effort.innerHTML = '';
    for (const l of levels) {
      const o = document.createElement('option');
      o.value = l; o.textContent = THINKING_EFFORT_LABELS[l] || l;
      effort.appendChild(o);
    }
    effort.value = levels.includes(cur) ? cur : (levels[0] || 'default');
    effort.disabled = !(profile && profile.supportsEffort);
    if (effortHint) effortHint.textContent = profile && profile.supportsEffort ? '模板支持 reasoning_effort' : '该模型模板没有推理强度参数';
  }
  const out = $('#thinkingProfileOut');
  if (out && profile) {
    const kind = profile.kind === 'none' ? '不支持思考' : profile.kind === 'always' ? '始终思考，不能关闭' : '混合思考，可开关';
    out.textContent = '思考能力：' + (profile.family || '未知模型') + ' · ' + kind
      + (profile.supportsEnableThinking ? ' · 支持 enable_thinking' : '')
      + (profile.supportsSoftSwitch ? ' · 支持 /think' : '')
      + (rec && rec.budget ? ' · 自动推荐 ' + rec.budget + ' tokens' : '')
      + (profile.note ? '。' + profile.note : '');
  } else if (out) {
    out.textContent = '思考能力：选择主模型后自动识别。';
  }
}


function syncImageAutoSize() {
  const on = $('#setImageLocalAutoSize').checked;
  for (const id of ['#setImageLocalWidth', '#setImageLocalHeight']) {
    const el = $(id);
    if (!el) continue;
    el.disabled = on;
    el.title = on ? '自动分辨率已开启：按显存、内存和线程数选择' : '';
  }
  const aspect = $('#setImageAspect');
  if (aspect && aspect !== $('#setImageLocalWidth')) aspect.disabled = !on;
}

function fillSettings() {
  const s = state.settings;
  if (!s) return;
  $('#setCtx').value = s.ctx;
  $('#setGpu').value = s.gpuLayers;
  $('#setThreads').value = s.threads;
  $('#setBatch').value = s.batch;
  $('#setTemp').value = s.temperature;
  $('#setTopP').value = s.topP;
  $('#setTopK').value = s.topK;
  $('#setRepeat').value = s.repeatPenalty;
  $('#setMaxTokens').value = s.maxTokens;
  $('#setReasoningBudget').value = s.reasoningBudget == null ? -1 : s.reasoningBudget;
  $('#setMinAnswerTokens').value = s.minAnswerTokens == null ? 768 : s.minAnswerTokens;
  $('#setPort').value = s.port || 18080;
  $('#setAuxPort').value = s.auxPort || 18081;
  $('#setAuxCtx').value = s.auxCtx == null ? 8192 : s.auxCtx;
  $('#setAuxLoadTimeout').value = s.auxLoadTimeoutSec == null ? 300 : s.auxLoadTimeoutSec;
  $('#setAuxTimeout').value = s.auxTimeoutSec == null ? 180 : s.auxTimeoutSec;
  $('#setMediaEngine').value = s.mediaEngine || 'auto';
  $('#setSearchPort').value = s.searchPort || 18082;
  $('#setSearchCtx').value = s.searchCtx == null ? 8192 : s.searchCtx;
  $('#setSearchLoadTimeout').value = s.searchLoadTimeoutSec == null ? 300 : s.searchLoadTimeoutSec;
  $('#setSearchTimeout').value = s.searchTimeoutSec == null ? 180 : s.searchTimeoutSec;
  $('#setSearchPlanner').value = s.searchPlanner || 'auto';
  $('#setVisionEngine').value = s.visionEngine || 'auto';
  $('#setVisionCtx').value = s.visionCtx == null ? 0 : s.visionCtx;
  $('#setVisionPort').value = s.visionPort || 18083;
  $('#setVisionLoadTimeout').value = s.visionLoadTimeoutSec == null ? 300 : s.visionLoadTimeoutSec;
  $('#setVisionTimeout').value = s.visionTimeoutSec == null ? 600 : s.visionTimeoutSec;
  $('#setVisionMaxTokens').value = s.visionMaxTokens == null ? 0 : s.visionMaxTokens;
  $('#setAsrEngine').value = s.asrEngine || 'auto';
  $('#setAsrCtx').value = s.asrCtx == null ? 0 : s.asrCtx;
  $('#setAsrPort').value = s.asrPort || 18084;
  $('#setAsrLoadTimeout').value = s.asrLoadTimeoutSec == null ? 300 : s.asrLoadTimeoutSec;
  $('#setAsrTimeout').value = s.asrTimeoutSec == null ? 600 : s.asrTimeoutSec;
  $('#setAsrMaxTokens').value = s.asrMaxTokens == null ? 0 : s.asrMaxTokens;
  $('#setAsrLocalModel').value = s.asrLocalModel || '';
  $('#setAsrLocalModelDir').value = s.asrLocalModelDir || '';
  $('#setAsrLanguage').value = s.asrLanguage || 'auto';
  $('#setAsrLocalWords').checked = s.asrLocalWords !== false;
  $('#setAsrAlignModel').value = s.asrAlignModel || '';
  $('#setAsrLocalVad').checked = s.asrLocalVad === true;
  $('#setAsrVadModel').value = s.asrVadModel || '';
  $('#setAsrLocalBackend').value = s.asrLocalBackend || 'auto';
  $('#setTranslateEngine').value = s.translateEngine || 'auto';
  $('#setTranslateCtx').value = s.translateCtx == null ? 0 : s.translateCtx;
  $('#setTranslatePort').value = s.translatePort || 18085;
  $('#setTranslateLoadTimeout').value = s.translateLoadTimeoutSec == null ? 300 : s.translateLoadTimeoutSec;
  $('#setTranslateTimeout').value = s.translateTimeoutSec == null ? 300 : s.translateTimeoutSec;
  $('#setTranslateMaxTokens').value = s.translateMaxTokens == null ? 0 : s.translateMaxTokens;
  $('#setCoderEngine').value = s.coderEngine || 'auto';
  $('#setCoderCtx').value = s.coderCtx == null ? 0 : s.coderCtx;
  $('#setCoderPort').value = s.coderPort || 18087;
  $('#setCoderLoadTimeout').value = s.coderLoadTimeoutSec == null ? 300 : s.coderLoadTimeoutSec;
  $('#setCoderTimeout').value = s.coderTimeoutSec == null ? 300 : s.coderTimeoutSec;
  $('#setCoderMaxTokens').value = s.coderMaxTokens == null ? 0 : s.coderMaxTokens;
  $('#setMusicEngine').value = s.musicEngine || 'auto';
  $('#setMusicCtx').value = s.musicCtx == null ? 0 : s.musicCtx;
  $('#setMusicPort').value = s.musicPort || 18086;
  $('#setMusicLoadTimeout').value = s.musicLoadTimeoutSec == null ? 300 : s.musicLoadTimeoutSec;
  $('#setMusicTimeout').value = s.musicTimeoutSec == null ? 600 : s.musicTimeoutSec;
  $('#setMusicMaxTokens').value = s.musicMaxTokens == null ? 0 : s.musicMaxTokens;
  $('#setMusicGenUrl').value = s.musicGenUrl || '';
  $('#setMusicGenKey').value = s.musicGenKey || '';
  $('#setMusicGenModel').value = s.musicGenModel || '';
  $('#setMusicGenFormat').value = s.musicGenFormat || 'wav';
  $('#setMusicGenTimeout').value = s.musicGenTimeoutSec == null ? 0 : s.musicGenTimeoutSec;
  if ($('#setMusicGenLoadTimeout')) $('#setMusicGenLoadTimeout').value = s.musicGenLoadTimeoutSec == null ? 600 : s.musicGenLoadTimeoutSec;
  $('#setMusicGenEngine').value = s.musicGenEngine || 'auto';
  $('#setMusicPython').value = s.musicPython || '';
  $('#setMusicGenModelDir').value = s.musicGenModelDir || '';
  $('#setMusicGenDevice').value = s.musicGenDevice || 'auto';
  $('#setMusicLocalRuntime').value = s.musicLocalRuntime || '';
  $('#setMusicLocalModelDir').value = s.musicLocalModelDir || '';
  $('#setMusicLocalFamily').value = s.musicLocalFamily || 'ace_music';
  $('#setMusicLocalBackend').value = s.musicLocalBackend || 'auto';
  $('#setMusicLocalThreads').value = s.musicLocalThreads == null ? 0 : s.musicLocalThreads;
  $('#setMusicLocalDurationSec').value = s.musicLocalDurationSec == null ? 30 : s.musicLocalDurationSec;
  $('#setMusicLocalSteps').value = s.musicLocalSteps == null ? 0 : s.musicLocalSteps;
  $('#setMusicLocalTimeoutSec').value = s.musicLocalTimeoutSec == null ? 0 : s.musicLocalTimeoutSec;
  $('#setMusicLocalLyrics').value = s.musicLocalLyrics || '';
  $('#setMusicLocalMemSaver').checked = s.musicLocalMemSaver !== false;
  $('#setTtsEngine').value = s.ttsEngine || 'auto';
  $('#setTtsApiUrl').value = s.ttsApiUrl || '';
  $('#setTtsApiKey').value = s.ttsApiKey || '';
  $('#setTtsApiModel').value = s.ttsApiModel || '';
  $('#setTtsVoice').value = s.ttsVoice || '';
  $('#setTtsFormat').value = s.ttsFormat || 'mp3';
  $('#setTtsApiTimeout').value = s.ttsApiTimeoutSec == null ? 180 : s.ttsApiTimeoutSec;
  $('#setTtsLocalModel').value = s.ttsLocalModel || '';
  $('#setTtsLocalModelDir').value = s.ttsLocalModelDir || '';
  $('#setTtsLocalVoice').value = s.ttsLocalVoice || 'serena';
  $('#setTtsLocalInstruct').value = s.ttsLocalInstruct || '';
  $('#setTtsLocalRefAudio').value = s.ttsLocalRefAudio || '';
  $('#setTtsLocalRefText').value = s.ttsLocalRefText || '';
  $('#setTtsLocalSpeed').value = s.ttsLocalSpeed == null ? 1 : s.ttsLocalSpeed;
  $('#setTtsLocalBackend').value = s.ttsLocalBackend || 'auto';
  $('#setImageEngine').value = s.imageEngine || 'auto';
  $('#setImageLocalRuntime').value = s.imageLocalRuntime || '';
  $('#setImageLocalFamily').value = s.imageLocalFamily || 'sd15';
  $('#setImageLocalModel').value = s.imageLocalModel || '';
  $('#setImageLocalLlm').value = s.imageLocalLlm || '';
  $('#setImageLocalVae').value = s.imageLocalVae || '';
  $('#setImageLocalBackend').value = s.imageLocalBackend || 'auto';
  $('#setImageLocalThreads').value = s.imageLocalThreads == null ? 0 : s.imageLocalThreads;
  $('#setImageLocalSteps').value = s.imageLocalSteps == null ? 20 : s.imageLocalSteps;
  $('#setImageLocalAutoSize').checked = s.imageLocalAutoSize !== false;
  $('#setImageAspect').value = s.imageAspect || 'auto';
  $('#setImageLocalWidth').value = s.imageLocalWidth == null ? 512 : s.imageLocalWidth;
  $('#setImageLocalHeight').value = s.imageLocalHeight == null ? 512 : s.imageLocalHeight;
  syncImageAutoSize();
  $('#setImageLocalTimeoutSec').value = s.imageLocalTimeoutSec == null ? 0 : s.imageLocalTimeoutSec;
  $('#setImageLocalNegative').value = s.imageLocalNegative || '';
  $('#setImageLocalClipOnCpu').checked = s.imageLocalClipOnCpu !== false;
  $('#setImageLocalVaeTiling').checked = s.imageLocalVaeTiling !== false;
  $('#setImageLocalFlashAttention').checked = s.imageLocalFlashAttention === true;
  $('#setVideoEngine').value = s.videoEngine || 'auto';
  $('#setVideoEngine').value = s.videoEngine || 'auto';
  $('#setVideoLocalRuntime').value = s.videoLocalRuntime || '';
  $('#setVideoLocalFamily').value = s.videoLocalFamily || 'auto';
  $('#setVideoLocalModel').value = s.videoLocalModel || '';
  $('#setVideoLocalVae').value = s.videoLocalVae || '';
  $('#setVideoLocalTextEncoder').value = s.videoLocalTextEncoder || '';
  $('#setVideoLocalAudioVae').value = s.videoLocalAudioVae || '';
  $('#setVideoLocalBackend').value = s.videoLocalBackend || 'auto';
  $('#setVideoLocalThreads').value = s.videoLocalThreads == null ? 0 : s.videoLocalThreads;
  $('#setVideoLocalWidth').value = s.videoLocalWidth == null ? 832 : s.videoLocalWidth;
  $('#setVideoLocalHeight').value = s.videoLocalHeight == null ? 480 : s.videoLocalHeight;
  $('#setVideoLocalFrames').value = s.videoLocalFrames == null ? 33 : s.videoLocalFrames;
  $('#setVideoLocalFps').value = s.videoLocalFps == null ? 16 : s.videoLocalFps;
  $('#setVideoLocalSteps').value = s.videoLocalSteps == null ? 20 : s.videoLocalSteps;
  $('#setVideoLocalCfg').value = s.videoLocalCfg == null ? 0 : s.videoLocalCfg;
  $('#setVideoLocalTimeoutSec').value = s.videoLocalTimeoutSec == null ? 0 : s.videoLocalTimeoutSec;
  $('#setVideoLocalNegative').value = s.videoLocalNegative || '';
  $('#setVideoLocalOffload').checked = s.videoLocalOffload !== false;
  $('#setVideoLocalVaeTiling').checked = s.videoLocalVaeTiling !== false;
  $('#setVideoLocalTemporalTiling').checked = s.videoLocalTemporalTiling === true;
  $('#setRerankCtx').value = s.rerankCtx == null ? 0 : s.rerankCtx;
  $('#setRerankPort').value = s.rerankPort || 18090;
  $('#setRerankLoadTimeout').value = s.rerankLoadTimeoutSec == null ? 300 : s.rerankLoadTimeoutSec;
  $('#setRerankTimeout').value = s.rerankTimeoutSec == null ? 20 : s.rerankTimeoutSec;
  $('#setRerankAutoStart').checked = s.rerankAutoStart !== false;
  $('#setRerankUrl').value = s.rerankUrl || '';
  $('#setEmbedCtx').value = s.embedCtx == null ? 1024 : s.embedCtx;
  $('#setEmbedBatch').value = s.embedBatch == null ? 512 : s.embedBatch;
  $('#setProvider').value = s.provider === 'remote' ? 'remote' : 'local';
  $('#setRemoteBase').value = s.remoteBase || '';
  $('#setRemoteKey').value = s.remoteKey || '';
  $('#setRemoteModel').value = s.remoteModel || '';
  $('#setModelCatalogUrl').value = s.modelCatalogUrl || '';
  $('#setModelCatalogTtl').value = String(s.modelCatalogTtlSec == null ? 3600 : s.modelCatalogTtlSec);
  $('#setContextFill').value = s.contextFill == null ? 0.9 : s.contextFill;
  $('#setCtxWarnPct').value = s.ctxWarnPct == null ? 85 : s.ctxWarnPct;
  $('#setCheckpointKeep').value = s.checkpointKeep == null ? 50 : s.checkpointKeep;
  $('#setReceiptKeepDays').value = s.receiptKeepDays == null ? 14 : s.receiptKeepDays;
  $('#setPromptReserve').value = s.promptReserve == null ? 1800 : s.promptReserve;
  $('#setSingleRatio').value = s.singleMessageRatio == null ? 0.45 : s.singleMessageRatio;
  $('#setMemorySummary').checked = s.memorySummaryEnabled !== false;
  $('#setMemorySummaryRatio').value = s.memorySummaryRatio == null ? 0.2 : s.memorySummaryRatio;
  $('#setMemoryCompactAfter').value = s.memoryCompactAfter == null ? 40 : s.memoryCompactAfter;
  $('#setP0MaxRounds').value = s.p0MaxRounds == null ? 0 : s.p0MaxRounds;
  $('#setP0FileLimit').value = s.p0FileLimit == null ? 0 : s.p0FileLimit;
  $('#setP0SubMaxTokens').value = s.p0SubMaxTokens == null ? 0 : s.p0SubMaxTokens;
  $('#setMediaPromptChars').value = s.mediaPromptChars == null ? 0 : s.mediaPromptChars;
  $('#setResearchCandidates').value = s.researchCandidates == null ? 0 : s.researchCandidates;
  $('#setResearchDigestChars').value = s.researchDigestChars == null ? 0 : s.researchDigestChars;
  $('#setResearchDigestLines').value = s.researchDigestLines == null ? 0 : s.researchDigestLines;
  $('#setResearchDocsChars').value = s.researchDocsChars == null ? 0 : s.researchDocsChars;
  $('#setResearchTries').value = s.researchTries == null ? 0 : s.researchTries;
  $('#setResearchOfficialRoots').value = s.researchOfficialRoots == null ? 3 : s.researchOfficialRoots;
  if ($('#setResearchSourceMode')) $('#setResearchSourceMode').value = s.researchSourceMode === 'any' ? 'any' : 'preferPrimary';
  $('#setAuxMaxTokens').value = s.auxMaxTokens == null ? 0 : s.auxMaxTokens;
  $('#setToolFailLimit').value = s.toolFailLimit == null ? 2 : s.toolFailLimit;
  if ($('#setChatIdleTimeoutMin')) $('#setChatIdleTimeoutMin').value = Math.max(1, Math.round((s.chatIdleTimeoutSec == null ? 900 : s.chatIdleTimeoutSec) / 60));
  $('#setCodeMaxFiles').value = s.codeMaxFiles == null ? 500 : s.codeMaxFiles;
  if ($('#setCodeIndexTimeoutSec')) $('#setCodeIndexTimeoutSec').value = s.codeIndexTimeoutSec == null ? 30 : s.codeIndexTimeoutSec;
  $('#setRepoMapBudget').value = s.repoMapBudget == null ? 0 : s.repoMapBudget;
  $('#setMultiEditMaxOps').value = s.multiEditMaxOps == null ? 400 : s.multiEditMaxOps;
  $('#setResearchPreset').value = s.researchPreset || 'auto';
  $('#setResearchDepth').value = s.deepResearchDepth == null ? 0 : s.deepResearchDepth;
  $('#setResearchSources').value = s.deepResearchSources == null ? 0 : s.deepResearchSources;
  $('#setResearchConcurrency').value = s.deepResearchConcurrency == null ? 0 : s.deepResearchConcurrency;
  $('#setResearchGapRounds').value = s.deepResearchGapRounds == null ? -1 : s.deepResearchGapRounds;
  $('#setResearchGapQueries').value = s.deepResearchGapQueries == null ? 0 : s.deepResearchGapQueries;
  $('#setResearchBudget').value = s.deepResearchBudget == null ? 0 : s.deepResearchBudget;
  $('#setResearchCitationRepair').value = s.researchCitationRepairAttempts == null ? 1 : s.researchCitationRepairAttempts;
  $('#setResearchCriticRounds').value = s.researchCriticRounds == null ? 1 : s.researchCriticRounds;
  $('#setResearchKbResults').value = s.researchKbResults == null ? 0 : s.researchKbResults;
  $('#setResearchKbToRemote').checked = !!s.researchKbToRemote;
  $('#setImageMaxSide').value = s.imageMaxSide == null ? 2048 : s.imageMaxSide;
  $('#setImageMaxCount').value = s.imageMaxCount == null ? 4 : s.imageMaxCount;
  $('#setImageInfoChartLocal').checked = s.imageInfoChartLocal !== false;
  $('#setImageMaxSteps').value = s.imageMaxSteps == null ? 150 : s.imageMaxSteps;
  $('#setVideoMaxW').value = s.videoMaxWidth == null ? 3840 : s.videoMaxWidth;
  $('#setVideoMaxH').value = s.videoMaxHeight == null ? 2160 : s.videoMaxHeight;
  $('#setVideoMaxFps').value = s.videoMaxFps == null ? 60 : s.videoMaxFps;
  $('#setVideoMaxDuration').value = s.videoMaxDuration == null ? 60 : s.videoMaxDuration;
  $('#setVideoMaxScenes').value = s.videoMaxScenes == null ? 6 : s.videoMaxScenes;
  $('#setToolPackUrl').value = s.toolPackUrl || '';
  $('#setToolPackMaxFiles').value = s.toolPackMaxFiles == null ? 30 : s.toolPackMaxFiles;
  $('#setToolPackMaxMb').value = s.toolPackMaxMb == null ? 2 : s.toolPackMaxMb;
  $('#setToolSchemaLimit').value = s.toolSchemaLimit == null ? 6 : s.toolSchemaLimit;
  $('#setToolPromptChars').value = s.toolPromptChars == null ? 120 : s.toolPromptChars;
  $('#setScanDepth').value = s.modelScanDepth || 12;
  $('#setModelProfile').value = s.modelProfile || 'auto';
  $('#setScanLimit').value = s.modelScanLimit || 2000;
  $('#setModelLoadTimeout').value = s.modelLoadTimeoutSec == null ? 600 : s.modelLoadTimeoutSec;
  $('#setModelStopTimeout').value = s.modelStopTimeoutSec == null ? 5 : s.modelStopTimeoutSec;
  $('#setToolOutCap').value = s.toolOutputCap == null ? 24000 : s.toolOutputCap;
  $('#setToolFallbackChars').value = s.toolFallbackChars == null ? 4000 : s.toolFallbackChars;
  $('#setToolPackTimeout').value = s.toolPackTimeoutSec == null ? 30 : s.toolPackTimeoutSec;
  $('#setMcpServers').value = s.mcpServers || '';
  $('#setMcpTimeout').value = s.mcpTimeoutSec == null ? 300 : s.mcpTimeoutSec;
  const spEnabled = $('#setSkillPackEnabled');
  if (spEnabled) spEnabled.checked = s.skillPackEnabled !== false;
  const spLimit = $('#setSkillPromptLimit');
  if (spLimit) spLimit.value = s.skillPromptLimit == null ? 0 : s.skillPromptLimit;
  const spChars = $('#setSkillPromptChars');
  if (spChars) spChars.value = s.skillPromptChars == null ? 160 : s.skillPromptChars;
  $('#setDownloadCap').value = s.downloadCapMb || 0;
  $('#setDownloadTimeout').value = s.downloadTimeoutSec || 0;
  $('#setDownloadReserve').value = s.downloadReserveMb == null ? 512 : s.downloadReserveMb;
  $('#setModelDownloadIdle').value = s.modelDownloadIdleSec == null ? 60 : s.modelDownloadIdleSec;
  $('#setResearchPageChars').value = s.researchPageChars == null ? 5000 : s.researchPageChars;
  $('#setResearchFetchChars').value = s.researchFetchChars == null ? 18000 : s.researchFetchChars;
  $('#setResearchSnippetChars').value = s.researchSnippetChars == null ? 1200 : s.researchSnippetChars;
  $('#setTaskLedgerEnabled').checked = s.taskLedgerEnabled !== false;
  if ($('#setProjectMemoryEnabled')) $('#setProjectMemoryEnabled').checked = s.projectMemoryEnabled !== false;
  if ($('#setProjectMemoryMaxItems')) $('#setProjectMemoryMaxItems').value = s.projectMemoryMaxItems == null ? 60 : s.projectMemoryMaxItems;
  if ($('#setProjectMemoryInjectChars')) $('#setProjectMemoryInjectChars').value = s.projectMemoryInjectChars == null ? 3000 : s.projectMemoryInjectChars;
  if ($('#setProjectMemoryDir')) $('#setProjectMemoryDir').value = s.projectMemoryDir || '';
  if ($('#setDesignGuideEnabled')) $('#setDesignGuideEnabled').checked = s.designGuideEnabled !== false;
  if ($('#setDesignGuideStyle')) $('#setDesignGuideStyle').value = s.designGuideStyle === 'light' ? 'light' : 'dark';
  if ($('#setP0MaxMinutes')) $('#setP0MaxMinutes').value = s.p0MaxMinutes == null ? 0 : s.p0MaxMinutes;
  $('#setTaskLedgerInjectChars').value = s.taskLedgerInjectChars == null ? 6000 : s.taskLedgerInjectChars;
  $('#setTaskLedgerDir').value = s.taskLedgerDir || '';
  $('#setTtsMaxChars').value = s.ttsMaxChars || 0;
  $('#setTtsTimeout').value = s.ttsTimeoutSec == null ? 600 : s.ttsTimeoutSec;
  $('#setWriteCap').value = s.writeCapMb || 2;
  $('#setListCap').value = s.listCap == null ? 300 : s.listCap;
  $('#setAllowCodeExec').checked = !!s.allowCodeExec;
  $('#setSandboxIsolateEnv').checked = s.sandboxIsolateEnv !== false;
  $('#setSandboxTrackChanges').checked = s.sandboxTrackChanges !== false;
  $('#setSandboxBlockNetwork').checked = s.sandboxBlockNetwork !== false;
  if ($('#setSandboxNetworkAsk')) $('#setSandboxNetworkAsk').checked = s.sandboxNetworkAsk !== false;
  $('#setSandboxScrubSecrets').checked = s.sandboxScrubSecrets !== false;
  $('#setSandboxTrackLimit').value = s.sandboxTrackLimit == null ? 20000 : s.sandboxTrackLimit;
  $('#setSandboxCommandMaxChars').value = s.sandboxCommandMaxChars == null ? 6000 : s.sandboxCommandMaxChars;
  $('#setSandboxMaxCodeKb').value = s.sandboxMaxCodeKb == null ? 1024 : s.sandboxMaxCodeKb;
  $('#setSandboxMaxArgs').value = s.sandboxMaxArgs == null ? 50 : s.sandboxMaxArgs;
  if ($('#setContainerBackend')) $('#setContainerBackend').value = s.sandboxContainerBackend || 'auto';
  if ($('#setContainerImage')) $('#setContainerImage').value = s.sandboxContainerImage || '';
  if ($('#setContainerNetwork')) $('#setContainerNetwork').checked = s.sandboxContainerNetwork === true;
  if ($('#setRenderFetch')) $('#setRenderFetch').checked = s.renderFetchEnabled === true;
  if ($('#setRenderFetchImage')) $('#setRenderFetchImage').value = s.renderFetchImage || 'lightpanda/browser:nightly';
  if ($('#setRenderFetchMirror')) $('#setRenderFetchMirror').value = s.renderFetchMirror == null ? 'docker.1ms.run' : s.renderFetchMirror;
  if ($('#setRenderFetchMinChars')) $('#setRenderFetchMinChars').value = s.renderFetchMinChars == null ? 600 : s.renderFetchMinChars;
  if ($('#setRenderFetchTimeout')) $('#setRenderFetchTimeout').value = s.renderFetchTimeoutSec == null ? 90 : s.renderFetchTimeoutSec;
  if ($('#setContainerArgs')) $('#setContainerArgs').value = s.sandboxContainerArgs || '';
  $('#setCodeTimeout').value = s.codeTimeoutSec || 120;
  $('#setTestTimeout').value = s.testTimeoutSec || 900;
  $('#setCodeTaskRepairAttempts').value = s.codeTaskRepairAttempts == null ? 2 : s.codeTaskRepairAttempts;
  $('#setApkDir').value = s.apkProjectDir || '';
  $('#setApkTask').value = s.apkTask || 'assembleDebug';
  $('#setApkTimeout').value = s.apkBuildTimeoutSec || 1800;
  $('#setJdkHome').value = s.jdkHome || '';
  $('#setAndroidSdk').value = s.androidSdkDir || '';
  $('#setGradleHome').value = s.gradleUserHome || '';
  $('#setRuntimeDir').value = s.runtimeDir || '';
  $('#setImageApiUrl').value = s.imageApiUrl || '';
  $('#setImageApiKey').value = s.imageApiKey || '';
  $('#setImageFallback').checked = s.imageFallback !== false;
  $('#setImageFallbackModel').value = s.imageFallbackModel || 'flux';
  $('#setImageFallbackKey').value = s.imageFallbackKey || '';
  $('#setImageTimeout').value = s.imageTimeoutSec || 90;
  $('#setImageModel').value = s.imageApiModel || '';
  $('#setImageSampler').value = s.imageSampler || 'Euler a';
  $('#setAgentSteps').value = s.agentSteps == null ? 8 : s.agentSteps;
  const legacyThinking = s.deepThinking === true ? 'on' : s.deepThinking === false ? 'off' : 'auto';
  $('#setThinkingMode').value = ['auto', 'on', 'off'].includes(s.thinkingMode) ? s.thinkingMode : legacyThinking;
  $('#setThinkingBudgetPreset').value = ['auto','off','minimal','low','medium','high','xhigh','max','custom'].includes(s.thinkingBudgetPreset) ? s.thinkingBudgetPreset : 'auto';
  $('#setReasoningBudget').value = s.reasoningBudget == null ? -1 : s.reasoningBudget;
  $('#setReasoningEffort').value = s.reasoningEffort || 'default';
  $('#setReasoningPreserve').checked = s.reasoningPreserve !== false;
  updateThinkingControls();
  $('#setShowThinking').checked = s.showThinking !== false;
  $('#setSystem').value = s.systemPrompt || '';
  $('#setEngine').value = ['bing', 'so', 'ddg'].includes(s.searchEngine) ? s.searchEngine : 'bing';
  $('#setProxy').value = s.proxy || '';
  $('#setSearchPages').value = s.searchPages || 2;
  $('#setSearchMaxPages').value = s.searchMaxPages || 5;
  $('#setKbTopN').value = s.kbTopN == null ? 4 : s.kbTopN;
  $('#setKbMinScore').value = s.kbMinScore == null ? 0.3 : s.kbMinScore;
  if ($('#setKbVecMinScore')) $('#setKbVecMinScore').value = s.kbVecMinScore == null ? 0.65 : s.kbVecMinScore;
  $('#setGithubToken').value = s.githubToken || '';
  $('#setSemanticKey').value = s.semanticScholarApiKey || '';
  $('#setSearchRss').checked = s.searchRss !== false;
  $('#setBlacklist').value = (s.siteBlacklist || []).join('\n');
  const sources = s.searchSources || ['bing', 'so', 'csdn', 'juejin', 'ddg', 'hn', 'stackoverflow', 'github', 'arxiv', 'openalex', 'pubmed'];
  $('#srcBing').checked = sources.includes('bing');
  $('#srcSo').checked = sources.includes('so');
  $('#srcCsdn').checked = sources.includes('csdn');
  $('#srcJuejin').checked = sources.includes('juejin');
  $('#srcDdg').checked = sources.includes('ddg');
  $('#srcHn').checked = sources.includes('hn');
  $('#srcStack').checked = sources.includes('stackoverflow');
  $('#srcGithub').checked = sources.includes('github');
  $('#srcArxiv').checked = sources.includes('arxiv');
  $('#srcSemantic').checked = sources.includes('semantic');
  $('#srcOpenalex').checked = sources.includes('openalex');
  $('#srcPubmed').checked = sources.includes('pubmed');
  $('#srcSearxng').checked = sources.includes('searxng');
  $('#setSearxngUrl').value = s.searxngUrl || '';
  $('#setRerankUrl').value = s.rerankUrl || '';
  $('#setAdblock').checked = !!s.adblock;
  $('#setUseKb').checked = !!s.useKb;
  $('#setTts').checked = !!s.tts;
  $('#setLocalApi').checked = !!s.localApi;
  $('#setApiPort').value = s.apiPort || 11434;
  $('#setApiToken').value = s.apiToken || '';
  $('#setApiHost').value = s.apiHost || '0.0.0.0';
  $('#setReadCap').value = s.readCapMb == null ? 32 : s.readCapMb;
  $('#setReadPageChars').value = s.readPageChars == null ? 12000 : s.readPageChars;
  $('#setBackupCap').value = s.backupWorkspaceCapMb == null ? 0 : s.backupWorkspaceCapMb;
  $('#setAutoStart').checked = !!s.autoStart;
  $('#setBackupWorkspace').checked = !!s.backupWorkspace;
  $('#apiHint').textContent = s.localApi ? '已开启 · 0.0.0.0:' + (s.apiPort || 11434) : '';
  const wi = state.info && state.info.workspaceInfo;
  $('#setWorkspace').textContent = (wi && wi.effective) || s.workspace || (state.info && state.info.workspace) || '';
  $('#setWorkspaceHint').textContent = wi
    ? (wi.fallbackUsed ? '设置路径不可用，已动态回退到「' + wi.source + '」：' + wi.effective : '当前来源：' + wi.source)
    : '';
  $('#aboutVer').textContent = 'v' + (state.info ? state.info.version : '0.1.0');
  const fv = $('#footVer'); if (fv) fv.textContent = 'v' + (state.info ? state.info.version : '0.1.0');
  if (state.info && state.info.hardware) {
    $('#aboutHw').textContent = state.info.hardware.cores + ' 核 · ' + state.info.hardware.memGB + 'G 内存 · ' + state.info.hardware.arch;
  }
  onAfterFill();
  markBuiltinRuntimeHints();
}

// 图片、音乐、语音识别里这几个“运行时目录 / 模型”留空是正常的：程序自带运行环境会接管。
// 原来虽然也有占位文字，但写的是“留空用 runtime/sd”这种内部叫法，看着还是像没配。
// 统一改成“留空即可用”，把话说白。
function markBuiltinRuntimeHints() {
  const hints = {
    setImageLocalRuntime: '留空即可用：程序自带图片运行环境（runtime/sd），不用手填',
    setMusicLocalRuntime: '留空即可用：程序自带音乐运行环境（runtime/audio），不用手填',
    setMusicPython: '留空即可用：程序自带 Python；也可填自己的 python.exe',
    setAsrAlignModel: '留空即可用：程序自带逐词对齐器；也可填自己的 .gguf',
    setAsrVadModel: '留空即可用：程序自带静音检测；也可填目录或模型文件',
  };
  for (const id of Object.keys(hints)) {
    const el = document.getElementById(id);
    if (el) el.placeholder = hints[id];
  }
}


function collectSettings() {
  return {
    chatModel: $('#setChatModel').value || state.settings.chatModel,
    mmproj: $('#setMmproj').value,
    auxModel: $('#setAuxModel').value,
    auxMmproj: $('#setAuxMmproj').value,
    auxCtx: Number($('#setAuxCtx').value) || 0,
    auxPort: Number($('#setAuxPort').value) || 18081,
    auxLoadTimeoutSec: Number($('#setAuxLoadTimeout').value) || 300,
    auxTimeoutSec: Number($('#setAuxTimeout').value) || 180,
    mediaEngine: $('#setMediaEngine').value || 'auto',
    searchModel: $('#setSearchModel').value,
    searchMmproj: $('#setSearchMmproj').value,
    searchCtx: Number($('#setSearchCtx').value) || 0,
    searchPort: Number($('#setSearchPort').value) || 18082,
    searchLoadTimeoutSec: Number($('#setSearchLoadTimeout').value) || 300,
    searchTimeoutSec: Number($('#setSearchTimeout').value) || 180,
    visionEngine: $('#setVisionEngine').value || 'auto',
    visionModel: $('#setVisionModel').value,
    visionMmproj: $('#setVisionMmproj').value,
    visionCtx: Number($('#setVisionCtx').value) || 0,
    visionPort: Number($('#setVisionPort').value) || 18083,
    visionLoadTimeoutSec: Number($('#setVisionLoadTimeout').value) || 300,
    visionTimeoutSec: Number($('#setVisionTimeout').value) || 600,
    visionMaxTokens: Number($('#setVisionMaxTokens').value) || 0,
    asrEngine: $('#setAsrEngine').value || 'auto',
    asrModel: $('#setAsrModel').value,
    asrMmproj: $('#setAsrMmproj').value,
    asrCtx: Number($('#setAsrCtx').value) || 0,
    asrPort: Number($('#setAsrPort').value) || 18084,
    asrLoadTimeoutSec: Number($('#setAsrLoadTimeout').value) || 300,
    asrTimeoutSec: Number($('#setAsrTimeout').value) || 600,
    asrMaxTokens: Number($('#setAsrMaxTokens').value) || 0,
    asrLocalModel: $('#setAsrLocalModel').value.trim(),
    asrLocalModelDir: $('#setAsrLocalModelDir').value.trim(),
    asrLanguage: $('#setAsrLanguage').value.trim() || 'auto',
    asrLocalWords: $('#setAsrLocalWords').checked,
    asrAlignModel: $('#setAsrAlignModel').value.trim(),
    asrLocalVad: $('#setAsrLocalVad').checked,
    asrVadModel: $('#setAsrVadModel').value.trim(),
    asrLocalBackend: $('#setAsrLocalBackend').value || 'auto',
    translateEngine: $('#setTranslateEngine').value || 'auto',
    translateModel: $('#setTranslateModel').value,
    translateMmproj: $('#setTranslateMmproj').value,
    translateCtx: Number($('#setTranslateCtx').value) || 0,
    translatePort: Number($('#setTranslatePort').value) || 18085,
    translateLoadTimeoutSec: Number($('#setTranslateLoadTimeout').value) || 300,
    translateTimeoutSec: Number($('#setTranslateTimeout').value) || 300,
    translateMaxTokens: Number($('#setTranslateMaxTokens').value) || 0,
    coderEngine: $('#setCoderEngine').value || 'auto',
    coderModel: $('#setCoderModel').value,
    coderMmproj: '',
    coderCtx: Number($('#setCoderCtx').value) || 0,
    coderPort: Number($('#setCoderPort').value) || 18087,
    coderLoadTimeoutSec: Number($('#setCoderLoadTimeout').value) || 300,
    coderTimeoutSec: Number($('#setCoderTimeout').value) || 300,
    coderMaxTokens: Number($('#setCoderMaxTokens').value) || 0,
    musicEngine: $('#setMusicEngine').value || 'auto',
    musicModel: $('#setMusicModel').value,
    musicMmproj: $('#setMusicMmproj').value,
    musicCtx: Number($('#setMusicCtx').value) || 0,
    musicPort: Number($('#setMusicPort').value) || 18086,
    musicLoadTimeoutSec: Number($('#setMusicLoadTimeout').value) || 300,
    musicTimeoutSec: Number($('#setMusicTimeout').value) || 600,
    musicMaxTokens: Number($('#setMusicMaxTokens').value) || 0,
    musicGenUrl: $('#setMusicGenUrl').value.trim(),
    musicGenKey: $('#setMusicGenKey').value.trim(),
    musicGenModel: $('#setMusicGenModel').value.trim(),
    musicGenFormat: $('#setMusicGenFormat').value.trim() || 'wav',
    musicGenTimeoutSec: Number($('#setMusicGenTimeout').value) || 0,
    musicGenLoadTimeoutSec: (Number($('#setMusicGenLoadTimeout').value) || 0) || 600,
    musicGenEngine: $('#setMusicGenEngine').value || 'auto',
    musicPython: $('#setMusicPython').value.trim(),
    musicGenModelDir: $('#setMusicGenModelDir').value.trim(),
    musicGenDevice: $('#setMusicGenDevice').value || 'auto',
    musicLocalRuntime: $('#setMusicLocalRuntime').value.trim(),
    musicLocalModel: $('#setMusicLocalModel').value,
    musicLocalModelDir: $('#setMusicLocalModelDir').value.trim(),
    musicLocalFamily: $('#setMusicLocalFamily').value || 'ace_music',
    musicLocalBackend: $('#setMusicLocalBackend').value || 'auto',
    musicLocalThreads: Number($('#setMusicLocalThreads').value) || 0,
    musicLocalDurationSec: Number($('#setMusicLocalDurationSec').value) || 30,
    musicLocalSteps: Number($('#setMusicLocalSteps').value) || 0,
    musicLocalTimeoutSec: Number($('#setMusicLocalTimeoutSec').value) || 0,
    musicLocalLyrics: $('#setMusicLocalLyrics').value.trim(),
    musicLocalMemSaver: $('#setMusicLocalMemSaver').checked,
    ttsEngine: $('#setTtsEngine').value || 'auto',
    ttsApiUrl: $('#setTtsApiUrl').value.trim(),
    ttsApiKey: $('#setTtsApiKey').value.trim(),
    ttsApiModel: $('#setTtsApiModel').value.trim(),
    ttsVoice: $('#setTtsVoice').value.trim(),
    ttsFormat: $('#setTtsFormat').value.trim() || 'mp3',
    ttsApiTimeoutSec: Number($('#setTtsApiTimeout').value) || 180,
    ttsLocalModel: $('#setTtsLocalModel').value.trim(),
    ttsLocalModelDir: $('#setTtsLocalModelDir').value.trim(),
    ttsLocalVoice: $('#setTtsLocalVoice').value || 'serena',
    ttsLocalInstruct: $('#setTtsLocalInstruct').value.trim(),
    ttsLocalRefAudio: $('#setTtsLocalRefAudio').value.trim(),
    ttsLocalRefText: $('#setTtsLocalRefText').value.trim(),
    ttsLocalSpeed: Number($('#setTtsLocalSpeed').value) || 1,
    ttsLocalBackend: $('#setTtsLocalBackend').value || 'auto',
    imageEngine: $('#setImageEngine').value || 'auto',
    imageLocalRuntime: $('#setImageLocalRuntime').value.trim(),
    imageLocalFamily: $('#setImageLocalFamily').value || 'sd15',
    imageLocalModel: $('#setImageLocalModel').value,
    imageLocalLlm: $('#setImageLocalLlm').value.trim(),
    imageLocalVae: $('#setImageLocalVae').value.trim(),
    imageLocalCfg: Number(state.settings.imageLocalCfg) || 0,
    imageLocalBackend: $('#setImageLocalBackend').value || 'auto',
    imageLocalThreads: Number($('#setImageLocalThreads').value) || 0,
    imageLocalSteps: Number($('#setImageLocalSteps').value) || 20,
    imageLocalAutoSize: $('#setImageLocalAutoSize').checked,
    imageAspect: $('#setImageAspect').value || 'auto',
    imageLocalWidth: Number($('#setImageLocalWidth').value) || 512,
    imageLocalHeight: Number($('#setImageLocalHeight').value) || 512,
    imageLocalTimeoutSec: Number($('#setImageLocalTimeoutSec').value) || 0,
    imageLocalNegative: $('#setImageLocalNegative').value.trim(),
    imageLocalClipOnCpu: $('#setImageLocalClipOnCpu').checked,
    imageLocalVaeTiling: $('#setImageLocalVaeTiling').checked,
    imageLocalFlashAttention: $('#setImageLocalFlashAttention').checked,
    videoEngine: $('#setVideoEngine').value || 'auto',
    videoLocalRuntime: $('#setVideoLocalRuntime').value.trim(),
    videoLocalFamily: $('#setVideoLocalFamily').value || 'auto',
    videoLocalModel: $('#setVideoLocalModel').value.trim(),
    videoLocalVae: $('#setVideoLocalVae').value.trim(),
    videoLocalTextEncoder: $('#setVideoLocalTextEncoder').value.trim(),
    videoLocalAudioVae: $('#setVideoLocalAudioVae').value.trim(),
    videoLocalBackend: $('#setVideoLocalBackend').value || 'auto',
    videoLocalThreads: Number($('#setVideoLocalThreads').value) || 0,
    videoLocalWidth: Number($('#setVideoLocalWidth').value) || 832,
    videoLocalHeight: Number($('#setVideoLocalHeight').value) || 480,
    videoLocalFrames: Number($('#setVideoLocalFrames').value) || 33,
    videoLocalFps: Number($('#setVideoLocalFps').value) || 16,
    videoLocalSteps: Number($('#setVideoLocalSteps').value) || 20,
    videoLocalCfg: Number($('#setVideoLocalCfg').value) || 0,
    videoLocalTimeoutSec: Number($('#setVideoLocalTimeoutSec').value) || 0,
    videoLocalNegative: $('#setVideoLocalNegative').value.trim(),
    videoLocalOffload: $('#setVideoLocalOffload').checked,
    videoLocalVaeTiling: $('#setVideoLocalVaeTiling').checked,
    videoLocalTemporalTiling: $('#setVideoLocalTemporalTiling').checked,
    rerankModel: $('#setRerankModel').value,
    rerankCtx: Number($('#setRerankCtx').value) || 0,
    rerankPort: Number($('#setRerankPort').value) || 18090,
    rerankLoadTimeoutSec: Number($('#setRerankLoadTimeout').value) || 300,
    rerankTimeoutSec: Number($('#setRerankTimeout').value) || 20,
    rerankAutoStart: $('#setRerankAutoStart').checked,
    searchPlanner: $('#setSearchPlanner').value || 'auto',
    embeddingModel: $('#setEmbedModel').value,
    ctx: Number($('#setCtx').value) || 0,
    gpuLayers: Number($('#setGpu').value),
    threads: Number($('#setThreads').value) || 0,
    batch: Number($('#setBatch').value) || 0,
    port: Number($('#setPort').value) || 18080,
    embedCtx: Number($('#setEmbedCtx').value) || 0,
    embedBatch: Number($('#setEmbedBatch').value) || 0,
    provider: $('#setProvider').value,
    remoteBase: $('#setRemoteBase').value.trim(),
    remoteKey: $('#setRemoteKey').value.trim(),
    remoteModel: $('#setRemoteModel').value.trim(),
    modelCatalogUrl: $('#setModelCatalogUrl').value.trim(),
    modelCatalogTtlSec: Number($('#setModelCatalogTtl').value) || 3600,
    contextFill: Number($('#setContextFill').value) || 0.9,
    ctxWarnPct: Math.min(100, Math.max(1, Number($('#setCtxWarnPct').value) || 85)),
    checkpointKeep: Math.min(500, Math.max(1, Number($('#setCheckpointKeep').value) || 50)),
    receiptKeepDays: Math.min(365, Math.max(1, Number($('#setReceiptKeepDays').value) || 14)),
    promptReserve: Number($('#setPromptReserve').value) || 0,
    singleMessageRatio: Number($('#setSingleRatio').value) || 0.45,
    memorySummaryEnabled: $('#setMemorySummary').checked,
    memorySummaryRatio: Math.max(0.01, Math.min(0.5, Number($('#setMemorySummaryRatio').value) || 0.2)),
    memoryCompactAfter: Math.max(0, Number($('#setMemoryCompactAfter').value) || 0),
    p0MaxRounds: Math.max(0, Number($('#setP0MaxRounds').value) || 0),
    p0FileLimit: Math.max(0, Number($('#setP0FileLimit').value) || 0),
    p0SubMaxTokens: Math.max(0, Number($('#setP0SubMaxTokens').value) || 0),
    mediaPromptChars: Math.max(0, Number($('#setMediaPromptChars').value) || 0),
    researchCandidates: Math.max(0, Number($('#setResearchCandidates').value) || 0),
    researchDigestChars: Math.max(0, Number($('#setResearchDigestChars').value) || 0),
    researchDigestLines: Math.max(0, Number($('#setResearchDigestLines').value) || 0),
    researchDocsChars: Math.max(0, Number($('#setResearchDocsChars').value) || 0),
    researchTries: Math.max(0, Number($('#setResearchTries').value) || 0),
    researchOfficialRoots: Math.max(1, Number($('#setResearchOfficialRoots').value) || 3),
    researchSourceMode: $('#setResearchSourceMode') && $('#setResearchSourceMode').value === 'any' ? 'any' : 'preferPrimary',
    auxMaxTokens: Number($('#setAuxMaxTokens').value) || 0,
    temperature: Number($('#setTemp').value),
    topP: Number($('#setTopP').value),
    topK: Number($('#setTopK').value),
    repeatPenalty: Number($('#setRepeat').value),
    maxTokens: Number($('#setMaxTokens').value) || 0,
    reasoningBudget: Number($('#setReasoningBudget').value) >= -1 ? Number($('#setReasoningBudget').value) : -1,
    minAnswerTokens: Number($('#setMinAnswerTokens').value) || 0,
    toolPackUrl: $('#setToolPackUrl').value.trim(),
    toolPackMaxFiles: Number($('#setToolPackMaxFiles').value) || 30,
    toolPackMaxMb: Number($('#setToolPackMaxMb').value) || 2,
    toolSchemaLimit: Math.max(0, Number($('#setToolSchemaLimit').value) || 0),
    toolPromptChars: Math.max(0, Number($('#setToolPromptChars').value) || 0),
    modelScanDepth: Number($('#setScanDepth').value) || 12,
    modelScanLimit: Number($('#setScanLimit').value) || 2000,
    modelLoadTimeoutSec: Number($('#setModelLoadTimeout').value) || 600,
    modelStopTimeoutSec: Number($('#setModelStopTimeout').value) || 5,
    toolOutputCap: Number($('#setToolOutCap').value) || 0,
    toolFallbackChars: Math.max(0, Number($('#setToolFallbackChars').value) || 0),
    toolPackTimeoutSec: Math.max(1, Number($('#setToolPackTimeout').value) || 30),
    mcpServers: $('#setMcpServers').value.trim(),
    mcpTimeoutSec: Math.max(1, Number($('#setMcpTimeout').value) || 300),
    skillPackEnabled: $('#setSkillPackEnabled') ? $('#setSkillPackEnabled').checked : true,
    skillPromptLimit: Math.max(0, Number($('#setSkillPromptLimit') && $('#setSkillPromptLimit').value) || 0),
    skillPromptChars: Math.max(0, Number($('#setSkillPromptChars') && $('#setSkillPromptChars').value) || 0),
    toolFailLimit: Number($('#setToolFailLimit').value),
    chatIdleTimeoutSec: Math.max(1, Number($('#setChatIdleTimeoutMin') && $('#setChatIdleTimeoutMin').value) || 15) * 60,
    codeMaxFiles: Number($('#setCodeMaxFiles').value) || 0,
    codeIndexTimeoutSec: Number($('#setCodeIndexTimeoutSec').value) || 30,
    repoMapBudget: Number($('#setRepoMapBudget').value) || 0,
    multiEditMaxOps: Number($('#setMultiEditMaxOps').value) || 0,
    researchPreset: $('#setResearchPreset').value || 'auto',
    deepResearchDepth: Math.max(0, Number($('#setResearchDepth').value) || 0),
    deepResearchSources: Math.max(0, Number($('#setResearchSources').value) || 0),
    deepResearchConcurrency: Math.max(0, Number($('#setResearchConcurrency').value) || 0),
    deepResearchGapRounds: Number($('#setResearchGapRounds').value) >= -1 ? Number($('#setResearchGapRounds').value) : -1,
    deepResearchGapQueries: Math.max(0, Number($('#setResearchGapQueries').value) || 0),
    deepResearchBudget: Math.max(0, Number($('#setResearchBudget').value) || 0),
    researchCitationRepairAttempts: Math.max(0, Number($('#setResearchCitationRepair').value) || 0),
    researchCriticRounds: Math.max(0, Number($('#setResearchCriticRounds').value) || 0),
    researchKbResults: Math.max(0, Number($('#setResearchKbResults').value) || 0),
    researchKbToRemote: $('#setResearchKbToRemote').checked,
    downloadCapMb: Number($('#setDownloadCap').value) || 0,
    downloadTimeoutSec: Math.max(0, Number($('#setDownloadTimeout').value) || 0),
    downloadReserveMb: Math.max(0, Number($('#setDownloadReserve').value) || 0),
    modelDownloadIdleSec: Math.max(0, Number($('#setModelDownloadIdle').value) || 0),
    researchPageChars: Math.max(1, Number($('#setResearchPageChars').value) || 5000),
    researchFetchChars: Math.max(1, Number($('#setResearchFetchChars').value) || 18000),
    researchSnippetChars: Math.max(1, Number($('#setResearchSnippetChars').value) || 1200),
    taskLedgerEnabled: $('#setTaskLedgerEnabled').checked,
    taskLedgerInjectChars: Math.max(500, Number($('#setTaskLedgerInjectChars').value) || 6000),
    taskLedgerDir: $('#setTaskLedgerDir').value.trim(),
    projectMemoryEnabled: $('#setProjectMemoryEnabled') ? $('#setProjectMemoryEnabled').checked : true,
    projectMemoryMaxItems: $('#setProjectMemoryMaxItems') ? Math.max(0, Number($('#setProjectMemoryMaxItems').value) || 0) : 60,
    projectMemoryInjectChars: $('#setProjectMemoryInjectChars') ? Math.max(0, Number($('#setProjectMemoryInjectChars').value) || 0) : 3000,
    projectMemoryDir: $('#setProjectMemoryDir') ? $('#setProjectMemoryDir').value.trim() : '',
    designGuideEnabled: $('#setDesignGuideEnabled') ? $('#setDesignGuideEnabled').checked : true,
    designGuideStyle: $('#setDesignGuideStyle') ? $('#setDesignGuideStyle').value : 'dark',
    p0MaxMinutes: $('#setP0MaxMinutes') ? Math.max(0, Number($('#setP0MaxMinutes').value) || 0) : 0,
    ttsMaxChars: Math.max(0, Number($('#setTtsMaxChars').value) || 0),
    ttsTimeoutSec: Math.max(10, Number($('#setTtsTimeout').value) || 600),
    writeCapMb: Number($('#setWriteCap').value) || 2,
    listCap: Number($('#setListCap').value) >= 0 ? Number($('#setListCap').value) : 300,
    allowCodeExec: $('#setAllowCodeExec').checked,
    sandboxIsolateEnv: $('#setSandboxIsolateEnv').checked,
    sandboxTrackChanges: $('#setSandboxTrackChanges').checked,
    sandboxBlockNetwork: $('#setSandboxBlockNetwork').checked,
    sandboxNetworkAsk: $('#setSandboxNetworkAsk') ? $('#setSandboxNetworkAsk').checked : true,
    sandboxScrubSecrets: $('#setSandboxScrubSecrets').checked,
    sandboxTrackLimit: Math.max(0, Number($('#setSandboxTrackLimit').value) || 0),
    sandboxCommandMaxChars: Math.max(0, Number($('#setSandboxCommandMaxChars').value) || 0),
    sandboxMaxCodeKb: Math.max(0, Number($('#setSandboxMaxCodeKb').value) || 0),
    sandboxMaxArgs: Math.max(0, Number($('#setSandboxMaxArgs').value) || 0),
    sandboxContainerBackend: $('#setContainerBackend') ? ($('#setContainerBackend').value || 'auto') : 'auto',
    sandboxContainerImage: $('#setContainerImage') ? $('#setContainerImage').value.trim() : '',
    sandboxContainerNetwork: $('#setContainerNetwork') ? $('#setContainerNetwork').checked : false,
    sandboxContainerArgs: $('#setContainerArgs') ? $('#setContainerArgs').value.trim() : '',
    renderFetchEnabled: $('#setRenderFetch') ? $('#setRenderFetch').checked : false,
    renderFetchImage: $('#setRenderFetchImage') ? ($('#setRenderFetchImage').value.trim() || 'lightpanda/browser:nightly') : 'lightpanda/browser:nightly',
    renderFetchMirror: $('#setRenderFetchMirror') ? $('#setRenderFetchMirror').value.trim() : '',
    renderFetchMinChars: $('#setRenderFetchMinChars') ? (Math.max(1, Number($('#setRenderFetchMinChars').value) || 600)) : 600,
    renderFetchTimeoutSec: $('#setRenderFetchTimeout') ? (Math.max(10, Number($('#setRenderFetchTimeout').value) || 90)) : 90,
    codeTimeoutSec: Number($('#setCodeTimeout').value) || 120,
    testTimeoutSec: Number($('#setTestTimeout').value) || 900,
    codeTaskRepairAttempts: Math.max(0, Number($('#setCodeTaskRepairAttempts').value) || 0),
    apkProjectDir: $('#setApkDir').value.trim(),
    apkTask: $('#setApkTask').value.trim() || 'assembleDebug',
    apkBuildTimeoutSec: Number($('#setApkTimeout').value) || 1800,
    jdkHome: $('#setJdkHome').value.trim(),
    androidSdkDir: $('#setAndroidSdk').value.trim(),
    gradleUserHome: $('#setGradleHome').value.trim(),
    runtimeDir: $('#setRuntimeDir').value.trim(),
    gpuBackend: $('#setRuntimeDir').value.trim()
      ? gpuBackend()
      : 'cpu',
    imageApiUrl: $('#setImageApiUrl').value.trim(),
    imageApiKey: $('#setImageApiKey').value.trim(),
    imageApiModel: $('#setImageModel').value.trim(),
    imageFallback: $('#setImageFallback').checked,
    imageFallbackModel: $('#setImageFallbackModel').value.trim() || 'flux',
    imageFallbackKey: $('#setImageFallbackKey').value.trim(),
    imageTimeoutSec: Number($('#setImageTimeout').value) || 90,
    imageInfoChartLocal: $('#setImageInfoChartLocal').checked,
    imageSampler: $('#setImageSampler').value.trim() || 'Euler a',
    imageMaxSide: Number($('#setImageMaxSide').value) || 0,
    imageMaxCount: Number($('#setImageMaxCount').value) || 1,
    imageMaxSteps: Number($('#setImageMaxSteps').value) || 1,
    videoMaxWidth: Number($('#setVideoMaxW').value) || 0,
    videoMaxHeight: Number($('#setVideoMaxH').value) || 0,
    videoMaxFps: Number($('#setVideoMaxFps').value) || 0,
    videoMaxDuration: Number($('#setVideoMaxDuration').value) || 0,
    videoMaxScenes: Number($('#setVideoMaxScenes').value) || 1,
    agentSteps: Number($('#setAgentSteps').value),
    thinkingMode: $('#setThinkingMode').value || 'auto',
    thinkingBudgetPreset: $('#setThinkingBudgetPreset').value || 'auto',
    reasoningEffort: $('#setReasoningEffort').value || 'default',
    reasoningFormat: state.settings.reasoningFormat || 'deepseek',
    reasoningPreserve: $('#setReasoningPreserve').checked,
    showThinking: $('#setShowThinking').checked,
    systemPrompt: $('#setSystem').value,
    searchEngine: $('#setEngine').value,
    searchSources: ['bing', 'so', 'csdn', 'juejin', 'ddg', 'hn', 'stackoverflow', 'github', 'arxiv', 'semantic', 'openalex', 'pubmed', 'searxng'].filter(k => $('#src' + ({ bing: 'Bing', so: 'So', csdn: 'Csdn', juejin: 'Juejin', ddg: 'Ddg', hn: 'Hn', stackoverflow: 'Stack', github: 'Github', arxiv: 'Arxiv', semantic: 'Semantic', openalex: 'Openalex', pubmed: 'Pubmed', searxng: 'Searxng' })[k]).checked),
    searchPages: Number($('#setSearchPages').value) || 2,
    searchMaxPages: Number($('#setSearchMaxPages').value) || 5,
    kbTopN: Math.max(0, Math.floor(Number($('#setKbTopN').value) || 0)),
    kbMinScore: (Number($('#setKbMinScore').value) >= 0 && $('#setKbMinScore').value !== '') ? Math.min(1, Number($('#setKbMinScore').value)) : 0.3,
    kbVecMinScore: (Number($('#setKbVecMinScore').value) > 0) ? Math.min(0.99, Math.max(0.3, Number($('#setKbVecMinScore').value))) : 0.65,
    searchRss: $('#setSearchRss').checked,
    siteBlacklist: $('#setBlacklist').value.split(/[\n,，]+/).map(x => x.trim()).filter(Boolean),
    githubToken: $('#setGithubToken').value.trim(),
    searxngUrl: $('#setSearxngUrl').value.trim(),
    rerankUrl: $('#setRerankUrl').value.trim(),
    semanticScholarApiKey: $('#setSemanticKey').value.trim(),
    proxy: $('#setProxy').value.trim(),
    adblock: $('#setAdblock').checked,
    useKb: $('#setUseKb').checked,
    tts: $('#setTts').checked,
    localApi: $('#setLocalApi').checked,
    apiPort: Number($('#setApiPort').value) || 11434,
    apiToken: $('#setApiToken').value.trim(),
    apiHost: $('#setApiHost').value.trim() || '0.0.0.0',
    readCapMb: Number($('#setReadCap').value) || 0,
    readPageChars: Number($('#setReadPageChars').value),
    backupWorkspaceCapMb: Number($('#setBackupCap').value) || 0,
    autoStart: $('#setAutoStart').checked,
    backupWorkspace: $('#setBackupWorkspace').checked,
    // 这些字段没有独立输入控件：保存时保留当前值，避免每次点保存被重置。
    asrLocalRuntime: state.settings.asrLocalRuntime || '',
    asrLocalFamily: state.settings.asrLocalFamily || 'qwen3_asr',
    asrLocalThreads: Number(state.settings.asrLocalThreads) || 0,
    asrLocalTimeoutSec: Number(state.settings.asrLocalTimeoutSec) || 0,
    ttsLocalRuntime: state.settings.ttsLocalRuntime || '',
    ttsLocalFamily: state.settings.ttsLocalFamily || 'qwen3_tts',
    ttsLocalThreads: Number(state.settings.ttsLocalThreads) || 0,
    ttsLocalTimeoutSec: Number(state.settings.ttsLocalTimeoutSec) || 0,
    ttsLocalMemSaver: state.settings.ttsLocalMemSaver !== false,
    musicGenServicePort: Number(state.settings.musicGenServicePort) || 0,
    modelCatalogTimeoutSec: Number(state.settings.modelCatalogTimeoutSec) || 8,
    runtimePackId: state.settings.runtimePackId || 'cpu',
    engineId: state.settings.engineId || 'auto',
    deepThinking: state.settings.deepThinking === true,
    modelProfile: $('#setModelProfile').value || 'auto',
  };
}


  return { fillSettings, collectSettings, syncImageAutoSize, updateThinkingControls };
}

if (typeof window !== 'undefined') window.createSettingsForm = createSettingsForm;
