'use strict';

// 媒体输入与生成：附件、拖放、音视频转写、TTS、抽帧、探测、录音。
// 只依赖注入的 api / DOM 查询 / 状态，不直接引用 app.js 的私有变量。

function createMediaTools({ api, $, state, toast, confirmBox, baseName, autoGrow }) {
  let mediaBusy = false;
  let genBusy = false;

  async function speak(text) {
    if (!state.settings || !state.settings.tts) { toast('先在设置里打开语音朗读'); return; }
    const r = await api.invoke('tts:speak', { text: text.slice(0, 3000) });
    if (r && r.ok) { $('#ttsAudio').src = r.data; $('#ttsAudio').play(); }
    else toast((r && r.error) || '朗读失败', true);
  }

  function renderAttachments() {
    const row = $('#attachRow');
    row.innerHTML = '';
    state.attachments.forEach((a, i) => {
      const el = document.createElement('div');
      el.className = 'attach';
      el.innerHTML = a.type === 'image' ? `<img src="${a.data}">` : `<div style="display:grid;place-items:center;height:100%;font-size:20px">🎵</div>`;
      const x = document.createElement('button');
      x.className = 'x'; x.textContent = '✕';
      x.addEventListener('click', () => { state.attachments.splice(i, 1); renderAttachments(); });
      el.appendChild(x);
      row.appendChild(el);
    });
  }

  function b64Bytes(u8) {
    let s = '';
    const step = 0x8000;
    for (let i = 0; i < u8.length; i += step) s += String.fromCharCode.apply(null, u8.subarray(i, i + step));
    return btoa(s);
  }

  async function blobToWav(blob) {
    const ab = await blob.arrayBuffer();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const audio = await ctx.decodeAudioData(ab.slice(0));
    const ch = audio.getChannelData(0);
    const rate = audio.sampleRate;
    const buf = new ArrayBuffer(44 + ch.length * 2);
    const dv = new DataView(buf);
    const w = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + ch.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    w(36, 'data'); dv.setUint32(40, ch.length * 2, true);
    let off = 44;
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true); off += 2;
    }
    await ctx.close();
    return 'data:audio/wav;base64,' + b64Bytes(new Uint8Array(buf));
  }

  function bind() {
    const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };

    on('#btnAttach', 'click', async () => {
      const p = await api.invoke('dialog:file', { filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
      if (!p) return;
      const r = await api.invoke('file:readData', p);
      if (r && r.ok) {
        state.attachments.push({ type: 'image', name: p.split(/[\\/]/).pop(), data: r.data, mime: r.mime, path: p });
        renderAttachments();
      } else toast((r && r.error) || '读取图片失败', true);
    });

    ['dragover', 'drop'].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
    document.addEventListener('drop', e => {
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) return;
      const imgs = files.filter(f => /^image\//.test(f.type));
      if (!imgs.length) { toast('这里只接收图片；音频/视频请用「音视频」按钮', true); return; }
      for (const f of imgs.slice(0, 8)) {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const comma = dataUrl.indexOf(',');
          state.attachments.push({ type: 'image', name: f.name, data: dataUrl.slice(comma + 1), mime: f.type, path: f.path || '' });
          renderAttachments();
        };
        reader.readAsDataURL(f);
      }
    });

    on('#btnMedia', 'click', async () => {
      if (mediaBusy) { toast('正在转写，请稍等…'); return; }
      const p = await api.invoke('dialog:media');
      if (!p) return;
      mediaBusy = true;
      const btn = $('#btnMedia');
      btn.disabled = true;
      const hintEl = $('#composerHint');
      const oldHint = hintEl.textContent;
      hintEl.textContent = '正在准备解码…';
      const off = api.on('media:progress', d => { hintEl.textContent = d.text || '正在处理…'; });
      try {
        const r = await api.invoke('media:transcribe', p);
        if (!r || !r.ok) { toast((r && r.error) || '转写失败', true); return; }
        if (!r.text) { toast('没有识别到语音内容', true); return; }
        const input = $('#input');
        const tag = r.kind === 'video' ? '视频' : '音频';
        const head = `【${tag}转写：${r.file} · ${Math.round(r.duration)}s】`;
        const ask = `\n\n请先通读上面的${tag}转写，给出：\n1. 一句话结论\n2. 关键要点（带时间点）\n3. 需要跟进的事项`;
        input.value = head + '\n' + r.text + ask;
        autoGrow(); input.focus();
        toast(`转写完成：${Math.round(r.duration)} 秒，${r.engine}`);
      } catch (e) {
        toast('转写失败：' + e.message, true);
      } finally {
        off();
        mediaBusy = false;
        btn.disabled = false;
        hintEl.textContent = oldHint;
      }
    });

    on('#btnGen', 'click', async () => {
      if (genBusy) { toast('正在处理上一个音视频任务…'); return; }
      const act = await api.invoke('dialog:mediaAction');
      if (act === 5 || act === undefined || act === null || act < 0) return;
      const input = $('#input');
      const text = input.value.trim();
      const hintEl = $('#composerHint');
      const oldHint = hintEl.textContent;
      const off = api.on('media:progress', d => { hintEl.textContent = d.text || '正在处理…'; });
      genBusy = true;
      try {
        if (act === 0) {
          if (!text) { toast('先在输入框写要朗读的文字，再点「成 → 文字转语音」', true); return; }
          const out = await api.invoke('dialog:save', {
            title: '保存生成的语音', defaultPath: '语音-' + new Date().toISOString().slice(0, 10) + '.mp3',
            filters: [{ name: 'MP3', extensions: ['mp3'] }, { name: 'WAV', extensions: ['wav'] }]
          });
          if (!out) return;
          hintEl.textContent = '本地语音合成中…';
          const r = await api.invoke('media:tts', text, out, { rate: 0 });
          if (!r || !r.ok) { toast((r && r.error) || '语音合成失败', true); return; }
          toast(`已生成 ${baseName(r.file)}（${Math.round(r.bytes / 1024)} KB）`);
          if (await confirmBox('语音已生成，打开所在文件夹？')) api.invoke('app:reveal', r.file);
          return;
        }
        if (act === 1) {
          if (!text) { toast('先在输入框写旁白文字，再选一张图片生成视频', true); return; }
          const img = await api.invoke('dialog:file', {
            title: '选一张图片作为画面', properties: ['openFile'],
            filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]
          });
          if (!img) return;
          const out = await api.invoke('dialog:save', {
            title: '保存生成的视频', defaultPath: '旁白视频-' + new Date().toISOString().slice(0, 10) + '.mp4',
            filters: [{ name: 'MP4 视频', extensions: ['mp4'] }]
          });
          if (!out) return;
          hintEl.textContent = '先本地合成旁白，再和图片合成视频…';
          const r = await api.invoke('media:narrationVideo', text, img, out, { width: 1280, height: 720 });
          if (!r || !r.ok) { toast((r && r.error) || '生成视频失败', true); return; }
          toast(`已生成 ${baseName(r.file)}（${(r.bytes / 1024 / 1024).toFixed(1)} MB）`);
          if (await confirmBox('视频已生成，打开所在文件夹？')) api.invoke('app:reveal', r.file);
          return;
        }
        if (act === 4) {
          if (!text) { toast('先在输入框写视频主题，再点「AI 分镜视频」', true); return; }
          const out = await api.invoke('dialog:save', {
            title: '保存 AI 分镜视频', defaultPath: 'AI分镜视频-' + new Date().toISOString().slice(0, 10) + '.mp4',
            filters: [{ name: 'MP4 视频', extensions: ['mp4'] }]
          });
          if (!out) return;
          hintEl.textContent = '生成画面、旁白并合成视频，免费图像通道可能要等一会儿…';
          const cfg = (state && state.settings) || {};
          const r = await api.invoke('media:aiVideo', {
            prompt: text, out, count: 1, duration: 6,
            width: Number(cfg.videoMaxWidth) || 1280,
            height: Number(cfg.videoMaxHeight) || 720,
            image_width: Number(cfg.imageLocalWidth) || 512,
            image_height: Number(cfg.imageLocalHeight) || 512,
            narration: true, narration_text: text,
          });
          if (!r || !r.ok) { toast((r && r.error) || 'AI 分镜视频生成失败', true); return; }
          toast(`已生成 ${baseName(r.file)}（${(r.bytes / 1024 / 1024).toFixed(1)} MB）`);
          if (await confirmBox('视频已生成，打开所在文件夹？')) api.invoke('app:reveal', r.file);
          return;
        }
        if (act === 2) {
          const p = await api.invoke('dialog:media');
          if (!p) return;
          const dir = await api.invoke('dialog:folder');
          if (!dir) return;
          const sec = Math.max(1, Math.min(60, parseInt(window.prompt('每隔几秒抽一帧？（1-60，默认 5）', '5') || '5', 10)));
          hintEl.textContent = '正在抽帧…';
          const r = await api.invoke('media:frames', p, dir, { interval: sec, max: 40 });
          if (!r || !r.ok) { toast((r && r.error) || '抽帧失败', true); return; }
          toast(`已抽出 ${r.count} 帧到 ${baseName(dir)}`);
          if (await confirmBox(`已抽出 ${r.count} 帧，打开文件夹查看？`)) api.invoke('app:reveal', dir);
          return;
        }
        if (act === 3) {
          const p = await api.invoke('dialog:media');
          if (!p) return;
          hintEl.textContent = '正在读取媒体信息…';
          const r = await api.invoke('media:probe', p);
          if (!r || !r.ok) { toast((r && r.error) || '读取失败', true); return; }
          input.value = `【媒体信息：${r.file}】\n类型：${r.kind}\n时长：${r.duration.toFixed(2)} 秒\n`
            + (r.hasVideo ? `画面：${r.width}x${r.height} · ${r.videoCodec}\n` : '')
            + (r.hasAudio ? `音轨：${r.audioCodec}\n` : '音轨：无\n')
            + `\n原始信息：\n${r.raw}`;
          autoGrow(); input.focus();
          toast(`读取完成：${r.kind} · ${r.duration.toFixed(1)} 秒`);
          return;
        }
      } catch (e) {
        toast('处理失败：' + e.message, true);
      } finally {
        off();
        genBusy = false;
        hintEl.textContent = oldHint;
      }
    });

    on('#btnMic', 'click', async () => {
      if (state.recorder && state.recorder.state === 'recording') {
        state.recorder.stop();
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream, { mimeType: 'audio/webm' });
        const chunks = [];
        rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        rec.onstop = async () => {
          stream.getTracks().forEach(t => t.stop());
          state.recorder = null;
          const blob = new Blob(chunks, { type: 'audio/webm' });
          toast('正在转写…');
          try {
            const wav = await blobToWav(blob);
            const r = await api.invoke('voice:transcribe', { data: wav, mime: 'audio/wav' });
            if (r && r.ok && r.text) {
              const input = $('#input');
              input.value = (input.value ? input.value + ' ' : '') + r.text;
              autoGrow(); input.focus();
              toast('已转写：' + r.engine);
            } else {
              const buf = await blob.arrayBuffer();
              state.attachments.push({ type: 'audio', name: '录音.webm', data: b64Bytes(new Uint8Array(buf)), mime: 'audio/webm' });
              renderAttachments();
              toast((r && r.error) || '转写失败，已作为音频附件添加', true);
            }
          } catch (e) { toast('转写失败：' + e.message, true); }
        };
        rec.start();
        state.recorder = rec;
        toast('录音中…再点麦克风停止');
      } catch (e) { toast('无法录音：' + e.message, true); }
    });
  }

  return { bind, speak, renderAttachments };
}

window.createMediaTools = createMediaTools;
