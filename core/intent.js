'use strict';

// 统一识别一轮对话的“场景意图”，供主进程和智能体共用。
// 关键原则：本地项目任务默认只给代码工具；只有用户明确要求图片/视频/联网时，
// 才额外放开对应工具，避免纯项目扫描被 search_web / image_generate 带偏。
const RE_LOCAL_CODE = /项目地图|项目结构|项目扫描|当前工作区|扫描.{0,12}工作区|入口文件|测试线索|代码索引|本地项目|工作区文件|项目目录|项目里|项目内|项目中的|项目任务|项目需要|项目要求|改文件|跨文件|重构|写代码|修\s*bug|补\s*bug|运行测试|跑测试|项目代码|代码库/i;
// 口语里常说“画一张图”“画只猫”“来个海报”，并不出现“图片/照片”这类名词。
// 这些说法必须能识别成图像任务，否则本地小模型看不到 image_generate，就会误去执行命令。
const RE_VISUAL = /(?:生成|制作|设计|绘制|画|改|编辑|处理|压缩|裁剪|换背景|修复|放大|抠图|去背景|来|搞|弄|出).{0,16}(?:图片|照片|封面|海报|插图|插画|信息图|配图|图像|图标|logo|头像|banner)|(?:图片|照片|封面|海报|插图|插画|信息图|配图|图像|图标|logo|头像|banner).{0,16}(?:生成|制作|设计|绘制|改|编辑|处理|压缩|裁剪|换背景|修复|放大|抠图|去背景)|(?<![动漫画版壁])画(?![布面质笔板廊像框])|绘制|作画|手绘|绘图|(?:生成|出|做|来|给)(?:一张|一幅|一个)?(?:图|图片|图像)(?!表|纸)/i;
const RE_VIDEO = /(?:生成|制作|做|剪辑|合成|编辑|渲染|处理|分析|转码).{0,16}(?:视频|短片|分镜|镜头|video|clip)|(?:视频|短片|分镜|镜头|video|clip).{0,16}(?:生成|制作|剪辑|合成|编辑|渲染|处理|分析|转码|旁白)/i;
const RE_AUDIO = /(?:生成|制作|合成|编辑|处理|转码|分析).{0,16}(?:音频|语音|配音|旁白|音乐|tts|audio|voice)|(?:音频|语音|配音|旁白|音乐|tts|audio|voice).{0,16}(?:生成|制作|合成|编辑|处理|转码|分析|朗读)|转写|字幕|听写|语音识别|transcrib|asr/i;
const RE_WEB = /联网|上网|网页搜索|在线搜索|网上搜索|查资料|查询最新|最新版本|官方文档|官方资料|开源项目|开源实现|公开项目|论文|文献|API\s*文档|依赖漏洞公告|安全公告|社区讨论|搜索公开|搜索资料/i;

function classify(text) {
  const t = String(text || '');
  const localCode = RE_LOCAL_CODE.test(t);
  const visual = RE_VISUAL.test(t);
  const video = RE_VIDEO.test(t);
  const audio = RE_AUDIO.test(t);
  const webRaw = RE_WEB.test(t);
  const webNegated = /不(?:要|需要|用|必)?(?:联网|上网|搜索)|禁止(?:联网|上网|搜索)|无需(?:联网|搜索|上网)|别(?:联网|搜索|上网)/i.test(t);
  const web = webRaw && !webNegated;
  return {
    localCode,
    visual,
    video,
    audio,
    web,
    // 纯本地任务：没有明确媒体/联网需求，才收紧工具。
    localOnly: localCode && !visual && !video && !audio && !web,
  };
}

// 从“扫描项目结构，并联网查 Electron 最新稳定版本”这类混合句里提取真正的网页检索词。
// 否则整句会被当作搜索词，搜回来的是“扫描仪/扫描软件”，完全跑偏。
function extractWebQuery(text) {
  const t = String(text || '').trim();
  if (!RE_WEB.test(t) || /不(?:要|需要|用|必)?(?:联网|上网|搜索)|禁止(?:联网|上网|搜索)|无需(?:联网|搜索|上网)|别(?:联网|搜索|上网)/i.test(t)) {
    return t;
  }
  const m = t.match(/(?:并|同时|然后|顺便|另外)?\s*(?:联网|上网|在线|网上|网页)?\s*(?:搜索|检索|查询|查(?!找|看|阅)|找)\s*(?:一下|下)?\s*([^。；\n]+)/i);
  if (m && String(m[1] || '').trim().length >= 2) {
    return String(m[1])
      .replace(/[，,；;]\s*(?:不改文件|不要改|不需修改|只读|不联网|不用联网).*$/i, '')
      .trim();
  }
  // 没有明显的检索动词时，至少去掉本地扫描前缀。
  return t
    .replace(/^(?:请|帮我|麻烦)?\s*(?:扫描|查看|分析).{0,40}(?:项目结构|项目地图|项目目录)[，,、；;]?\s*/i, '')
    .trim();
}

module.exports = { classify, extractWebQuery, RE_LOCAL_CODE, RE_VISUAL, RE_VIDEO, RE_AUDIO, RE_WEB };
