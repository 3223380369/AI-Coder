'use strict';

// 可下载/可连接的真实模型包。URL 固定到 HF 提交版本，大小与 SHA256 来自
// 仓库 LFS 元数据；下载器会逐字节校验，不再用“接近大小”判断完成。
const PACKS = [
  {
    id: 'qwen35-9b-q4',
    title: 'Qwen3.5-9B Q4_K_M',
    role: 'main',
    roleName: '主智能体 / 工具路由',
    family: 'Qwen3.5-9B',
    tier: 'CPU 16GB / GPU 8GB',
    sizeGB: 5.29,
    recommended: true,
    why: 'BFCL-V4 66.1%、TAU2 79.1%、LiveCodeBench v6 65.6%；4B 只有 50.3%。这是本机 16GB 内存下最值得上的工具模型。',
    files: [
      { name: 'Qwen3.5-9B-Q4_K_M.gguf', size: 5680522464, sha256: '03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8', sizeGB: 5.29, repo: 'unsloth/Qwen3.5-9B-GGUF', revision: '3885219b6810b007914f3a7950a8d1b469d598a5', path: 'Qwen3.5-9B-Q4_K_M.gguf', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf' },
      { name: 'mmproj-F16.gguf', size: 918166080, sha256: 'f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f', sizeGB: 0.86, repo: 'unsloth/Qwen3.5-9B-GGUF', revision: '3885219b6810b007914f3a7950a8d1b469d598a5', path: 'mmproj-F16.gguf', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/mmproj-F16.gguf', mmproj: true },
    ],
  },
  {
    id: 'qwen35-9b-q8',
    title: 'Qwen3.5-9B Q8_0',
    role: 'main',
    roleName: '主智能体（32GB 内存档）',
    family: 'Qwen3.5-9B',
    tier: 'CPU 32GB / GPU 16GB+',
    sizeGB: 9.53,
    recommended: false,
    why: 'Q8 比 Q4 更稳，适合 32GB 内存或 16GB+ 显存；本机 16GB 内存不建议常驻 Q8。',
    files: [
      { name: 'Qwen3.5-9B-Q8_0.gguf', size: 9527502048, sha256: '809626574d0cb43d4becfa56169980da2bb448f2299270f7be443cb89d0a6ae4', sizeGB: 9.53, repo: 'unsloth/Qwen3.5-9B-GGUF', revision: '3885219b6810b007914f3a7950a8d1b469d598a5', path: 'Qwen3.5-9B-Q8_0.gguf', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q8_0.gguf' },
      { name: 'mmproj-F16.gguf', size: 918166080, sha256: 'f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f', sizeGB: 0.86, repo: 'unsloth/Qwen3.5-9B-GGUF', revision: '3885219b6810b007914f3a7950a8d1b469d598a5', path: 'mmproj-F16.gguf', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/mmproj-F16.gguf', mmproj: true },
    ],
  },
  {
    id: 'qwen3-asr-1.7b-q8',
    title: 'Qwen3-ASR-1.7B Q8_0',
    role: 'asr',
    roleName: '语音转写',
    family: 'Qwen3-ASR-1.7B',
    tier: 'CPU 8GB+ / GPU 4GB+',
    sizeGB: 2.30,
    recommended: true,
    runtime: 'audio.cpp',
    engineFamily: 'qwen3_asr',
    why: '30 语种和 22 种中文方言，5.39 秒中文音频实测转写与原文完全一致；本地 audio.cpp 直接加载，不依赖云端。',
    files: [
      { name: 'qwen3-asr-1.7b-q8_0.gguf', size: 2473017600, sha256: '3bc2462eca3a3a8f56abcd860d0943ffdc0546547dde55a9d08589607d6f3936', sizeGB: 2.30, repo: 'audio-cpp/audio.cpp-gguf', revision: '6cfb9fb92f11caa4c99665eff95f9ed44daad818', path: 'Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf', url: 'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/6cfb9fb92f11caa4c99665eff95f9ed44daad818/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf' },
    ],
  },
  {
    id: 'qwen3-asr-0.6b-q8',
    title: 'Qwen3-ASR-0.6B Q8_0',
    role: 'asr',
    roleName: '语音转写（低延迟）',
    family: 'Qwen3-ASR-0.6B',
    tier: 'CPU 4GB+ / 实时字幕',
    sizeGB: 1.07,
    recommended: false,
    runtime: 'audio.cpp',
    engineFamily: 'qwen3_asr',
    why: '同家族的轻量档，适合实时字幕和短音频快速转写；精度低于 1.7B，默认仍用 1.7B。',
    files: [
      { name: 'qwen3-asr-0.6b-q8_0.gguf', size: 1151279968, sha256: '5c53bbb9a6b2ade85c16c290c560658ca18b78a23c323378528f1f945683fcbe', sizeGB: 1.07, repo: 'audio-cpp/audio.cpp-gguf', revision: '6cfb9fb92f11caa4c99665eff95f9ed44daad818', path: 'Qwen3-ASR-0.6B-GGUF/qwen3-asr-0.6b-q8_0.gguf', url: 'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/6cfb9fb92f11caa4c99665eff95f9ed44daad818/Qwen3-ASR-0.6B-GGUF/qwen3-asr-0.6b-q8_0.gguf' },
    ],
  },
  {
    id: 'qwen3-tts-1.7b-customvoice-q8',
    title: 'Qwen3-TTS-1.7B CustomVoice Q8_0',
    role: 'tts',
    roleName: '语音合成',
    family: 'Qwen3-TTS-12Hz-1.7B-CustomVoice',
    tier: 'CPU 8GB+ / GPU 4GB+',
    sizeGB: 2.62,
    recommended: true,
    runtime: 'audio.cpp',
    engineFamily: 'qwen3_tts',
    why: '9 个内置音色，中文风格指令和语速可调；已实测生成 4.64 秒 24kHz 中文 WAV，文件非静音。',
    files: [
      { name: 'qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf', size: 2817055200, sha256: 'c8ac3f94b6e73f137c0e7ecc9270bc8faec7a476ff799b87e48844d1d0987ac3', sizeGB: 2.62, repo: 'audio-cpp/audio.cpp-gguf', revision: '6cfb9fb92f11caa4c99665eff95f9ed44daad818', path: 'Qwen3-TTS-12Hz-1.7B-CustomVoice-GGUF/qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf', url: 'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/6cfb9fb92f11caa4c99665eff95f9ed44daad818/Qwen3-TTS-12Hz-1.7B-CustomVoice-GGUF/qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf' },
    ],
  },
  {
    id: 'hy-mt3-1.8b-q4',
    title: 'Hy-MT3-1.8B Q4_K_M',
    role: 'translate',
    roleName: '翻译（102 语种）',
    family: 'Hy-MT3-1.8B',
    tier: 'CPU 8GB+ / 低配首选',
    sizeGB: 1.26,
    recommended: true,
    runtime: 'llama.cpp',
    engineFamily: 'hy_mt3',
    why: '腾讯混元第三代翻译模型，102 语种、Apache 2.0；通用翻译 75.05 分，1.26GB 就能离线跑。GGUF 上下文固定 8K，长文档必须分段。',
    files: [
      { name: 'Hy-MT3-1.8B-Q4_K_M.gguf', size: 1348432160, sha256: 'bae6e591103654ff43ef0de7d1492f6e6df1f955505f6bb2cc52e86fc399a942', sizeGB: 1.26, repo: 'tencent/Hy-MT3-1.8B-GGUF', revision: '02969629feae5b30a9c084179517a5de188f8862', path: 'Hy-MT3-1.8B-Q4_K_M.gguf', url: 'https://hf-mirror.com/tencent/Hy-MT3-1.8B-GGUF/resolve/02969629feae5b30a9c084179517a5de188f8862/Hy-MT3-1.8B-Q4_K_M.gguf' },
    ],
  },
  {
    id: 'hy-mt3-7b-q4',
    title: 'Hy-MT3-7B Q4_K_M',
    role: 'translate',
    roleName: '翻译（高精度档）',
    family: 'Hy-MT3-7B',
    tier: 'CPU 16GB / GPU 8GB',
    sizeGB: 4.79,
    recommended: false,
    runtime: 'llama.cpp',
    engineFamily: 'hy_mt3',
    why: '同家族 7B 档，通用翻译 86.12 分，比 1.8B 高 11 分；4.79GB，16GB 内存可跑，术语和长句更稳。',
    files: [
      { name: 'Hy-MT3-7B-Q4_K_M.gguf', size: 5145531232, sha256: 'e08a5098918c6615e1a84fbe714637237bfdc832e17761bdde4bb65878eb17c9', sizeGB: 4.79, repo: 'tencent/Hy-MT3-7B-GGUF', revision: '4447cb3fa166b0a9b7219fe942a7fa979ac46423', path: 'Hy-MT3-7B-Q4_K_M.gguf', url: 'https://hf-mirror.com/tencent/Hy-MT3-7B-GGUF/resolve/4447cb3fa166b0a9b7219fe942a7fa979ac46423/Hy-MT3-7B-Q4_K_M.gguf' },
    ],
  },
  {
    id: 'hy-mt3-30b-a3b-q4',
    title: 'Hy-MT3-30B-A3B Q4_K_M',
    role: 'translate',
    roleName: '翻译（旗舰档）',
    family: 'Hy-MT3-30B-A3B',
    tier: 'CPU 32GB / GPU 24GB',
    sizeGB: 18.15,
    recommended: false,
    runtime: 'llama.cpp',
    engineFamily: 'hy_mt3',
    why: '30B 总参只激活 3B，通用翻译 88.50 分，官方口径非思考模式综合最佳；18.15GB，32GB 内存可常驻，速度接近小模型。',
    files: [
      { name: 'Hy-MT3-30B-A3B-Q4_K_M.gguf', size: 19502694048, sha256: '6e301af0e6d374ff16953dd61665c53e2993ef0b439e2d5ee28f1b6f6570bfea', sizeGB: 18.15, repo: 'tencent/Hy-MT3-30B-A3B-GGUF', revision: 'f42e8581c94e4d1b2259d6171fa199a7fae56edd', path: 'Hy-MT3-30B-A3B-Q4_K_M.gguf', url: 'https://hf-mirror.com/tencent/Hy-MT3-30B-A3B-GGUF/resolve/f42e8581c94e4d1b2259d6171fa199a7fae56edd/Hy-MT3-30B-A3B-Q4_K_M.gguf' },
    ],
  },
  {
    id: 'ace-music-v1-flash-q4',
    title: 'ACE Music V1 Flash Q4_0',
    role: 'musicgen',
    roleName: '音乐生成（歌曲/纯音乐）',
    family: 'ACE Music V1 Flash',
    tier: 'CPU 16GB / GPU 8GB+',
    sizeGB: 4.55,
    recommended: false,
    runtime: 'audio.cpp',
    engineFamily: 'ace_music',
    why: '描述加可选歌词直接生成 48kHz 立体声歌曲或纯音乐，30 种语言；4.55GB 权重，比 ACE-Step 更轻，适合作为本地音乐的主力或备用。',
    files: [
      { name: 'ace-music-v1-flash-q4_0.gguf', size: 4889680864, sha256: 'f29daa96bcb624b4961ce24b92797cf33638bbb04cc28f921211d90a0b63a942', sizeGB: 4.55, repo: 'audio-cpp/ACE-Music-V1-Flash-GGUF', revision: '61ee69f3f79198fad2618a53cb94059f6c5697f7', path: 'ace-music-v1-flash-q4_0.gguf', url: 'https://hf-mirror.com/audio-cpp/ACE-Music-V1-Flash-GGUF/resolve/61ee69f3f79198fad2618a53cb94059f6c5697f7/ace-music-v1-flash-q4_0.gguf',
        // 早期从另一路源下到的同架构旧打包版（本机 4.55GB 那份），大小差 2336 字节、权重不同但结构一致；保留为可接受旧版，免得为 2KB 差异重下 4.5GB。
        alts: [{ size: 4889678528, sha256: '6c29a9a25f1f4f4d303f36437f0a7055d4ecffcedb7d6a8885d61370fb66b9b3' }] },
    ],
  },
  {
    id: 'ace-step-1.5-turbo-q8',
    title: 'ACE-Step 1.5 Turbo Q8_0',
    role: 'musicgen',
    roleName: '音乐生成（高音质）',
    family: 'ACE-Step 1.5',
    tier: 'CPU 24GB+ / GPU 8GB+',
    sizeGB: 5.76,
    recommended: false,
    runtime: 'audio.cpp',
    engineFamily: 'ace_step',
    why: '文本→音乐/编辑/翻唱，音质高于 ACE Music V1 Flash；6.18GB 权重，16GB 本机需内存调度，目标机可直接常驻。',
    files: [
      { name: 'ace-step-1.5-turbo-q8_0.gguf', size: 6185468096, sha256: '1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63', sizeGB: 5.76, repo: 'audio-cpp/audio.cpp-gguf', revision: '6cfb9fb92f11caa4c99665eff95f9ed44daad818', path: 'ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf', url: 'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/6cfb9fb92f11caa4c99665eff95f9ed44daad818/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf' },
    ],
  },
  {
    id: 'wan21-t2v-13b-q8',
    title: 'Wan2.1 T2V 1.3B Q8_0',
    role: 'video',
    roleName: '本地视频生成',
    family: 'Wan2.1-T2V-1.3B',
    tier: 'CPU 16GB / GPU 6GB+',
    sizeGB: 5.12,
    recommended: true,
    runtime: 'sd.cpp',
    engineFamily: 'wan',
    why: '真正的文生视频后端：1.3B Q8 权重 + Wan2.1 VAE + UMT5 Q4 文本编码器，480P、33 帧、16fps；CPU 可跑，目标机可用 Vulkan/CUDA 加速。',
    files: [
      { name: 'wan2.1_t2v_1.3b-q8_0.gguf', size: 1587083488, sha256: '8f10260cc26498fee303851ee1c2047918934125731b9b78d4babfce4ec27458', sizeGB: 1.48, repo: 'calcuis/wan-gguf', revision: 'a06b67e9de7a93117b8734c24bcae740dfd2cdad', path: 'wan2.1_t2v_1.3b-q8_0.gguf', url: 'https://hf-mirror.com/calcuis/wan-gguf/resolve/a06b67e9de7a93117b8734c24bcae740dfd2cdad/wan2.1_t2v_1.3b-q8_0.gguf', kind: 'diffusion' },
      { name: 'wan_2.1_vae_fp32-f16.gguf', size: 253875904, sha256: '290e463b9d6680146cfd06e5740adb918b239ac8aef1f64f9d4d35fa11747bcd', sizeGB: 0.24, repo: 'calcuis/wan-gguf', revision: 'a06b67e9de7a93117b8734c24bcae740dfd2cdad', path: 'wan_2.1_vae_fp32-f16.gguf', url: 'https://hf-mirror.com/calcuis/wan-gguf/resolve/a06b67e9de7a93117b8734c24bcae740dfd2cdad/wan_2.1_vae_fp32-f16.gguf', kind: 'vae' },
      { name: 'umt5-xxl-encoder-Q4_K_M.gguf', size: 3655145312, sha256: '17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40', sizeGB: 3.40, repo: 'city96/umt5-xxl-encoder-gguf', revision: 'b535255bee98c2b0a59ea7c0ae2dcd0c6657b3b7', path: 'umt5-xxl-encoder-Q4_K_M.gguf', url: 'https://hf-mirror.com/city96/umt5-xxl-encoder-gguf/resolve/b535255bee98c2b0a59ea7c0ae2dcd0c6657b3b7/umt5-xxl-encoder-Q4_K_M.gguf', kind: 'textEncoder' },
    ],
  },
  {
    id: 'qwen3-embedding-0.6b',
    title: 'Qwen3-Embedding-0.6B Q8_0',
    role: 'embed',
    roleName: '知识库 / 代码检索',
    family: 'Qwen3-Embedding-0.6B',
    tier: '所有档位',
    sizeGB: 0.60,
    recommended: true,
    why: 'MTEB-Code 75.41；CPU 上比 4B 嵌入更划算，配知识库直接可用。',
    files: [
      { name: 'Qwen3-Embedding-0.6B-Q8_0.gguf', size: 639150592, sha256: '06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439', sizeGB: 0.60, repo: 'Qwen/Qwen3-Embedding-0.6B-GGUF', revision: '370f27d7550e0def9b39c1f16d3fbaa13aa67728', path: 'Qwen3-Embedding-0.6B-Q8_0.gguf', url: 'https://hf-mirror.com/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/370f27d7550e0def9b39c1f16d3fbaa13aa67728/Qwen3-Embedding-0.6B-Q8_0.gguf' },
    ],
  },
];

function get(id) { return findIn(PACKS, id); }

function findIn(packs, id) {
  return (Array.isArray(packs) ? packs : PACKS).find(p => p && p.id === id) || null;
}

function fileExists(dir, name, fs, expectedSize, altSizes) {
  try {
    const p = require('path').join(dir, name);
    if (!fs.existsSync(p)) return false;
    const size = fs.statSync(p).size;
    // 目录清单里的大小是真实字节数；有精确值时必须完全一致，
    // 半截文件或分片缺失不能显示成“已安装”。上游重新打包过的旧版（登记在 alts 里）也算已安装。
    const alts = Array.isArray(altSizes) ? altSizes.map(Number).filter(n => n > 0) : [];
    if (alts.includes(size)) return true;
    if (Number(expectedSize) > 0) return size === Number(expectedSize);
    return size > 1024 * 1024;
  } catch (_) { return false; }
}

function listWith(packs, dirs, fs) {
  const d = Array.isArray(dirs) ? dirs : [];
  const source = Array.isArray(packs) && packs.length ? packs : PACKS;
  return source.map(p => {
    const files = (p.files || []).map(f => {
      const altSizes = (Array.isArray(f.alts) ? f.alts : []).map(a => a && a.size);
      const found = d.find(dir => fileExists(dir, f.name, fs, f.size, altSizes)) || '';
      const actualPath = found ? require('path').join(found, f.name) : '';
      return { name: f.name, displayName: actualPath ? require('path').basename(actualPath) : f.name, size: f.size, sha256: f.sha256, repo: f.repo, revision: f.revision, repoPath: f.path, sizeGB: f.sizeGB, url: f.url, mmproj: !!f.mmproj, kind: f.kind || '', installed: !!found, path: actualPath };
    });
    const all = files.length > 0 && files.every(f => f.installed);
    // 同族但不同量化/不同来源的现有文件：不冒充“精确包已安装”，只作为可立即连接的本机候选。
    const exact = new Set((p.files || []).map(f => f.name));
    const nearby = [];
    for (const dir of d) {
      let entries = [];
      try { entries = fs.readdirSync(dir); } catch (_) { continue; }
      for (const name of entries) {
        if (!/\.gguf$/i.test(name) || exact.has(name) || /mmproj/i.test(name)) continue;
        if (!name.toLowerCase().includes(String(p.family || '').toLowerCase())) continue;
        const full = require('path').join(dir, name);
        try {
          const size = fs.statSync(full).size;
          if (size > 1024 * 1024 * 1024) nearby.push({ name, path: full, sizeGB: +(size / 1024 ** 3).toFixed(2) });
        } catch (_) {}
      }
    }
    return { ...p, files, installed: all, installedCount: files.filter(f => f.installed).length, totalCount: files.length, nearby: nearby.slice(0, 3) };
  });
}

function list(dirs, fs) { return listWith(PACKS, dirs, fs); }

module.exports = { PACKS, get, findIn, list, listWith };
