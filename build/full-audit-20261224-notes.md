# APK 全量审计底稿（2026-12-24）

> 状态更新：自有 Java 后续已完成 94/94 通读。本底稿保留早期 53/94 的过程记录，不再作为最终结论；最终复核报告为 `C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\AI码匠-APK全量源码与功能审计-0.5.11.md`。最终报告已撤回本底稿中不再符合当前源码的旧条目。

口径：只记录本轮重新读到的源码事实；“待核”不是最终缺陷，“确认”也只代表静态代码链路确认，不冒充真机验证。本轮尚未修改源码。

## 已完整读取

- Manifest、README、字符串/颜色/主题及桌面小组件资源。
- 自有 JNI：`llama_jni.cpp`、`whisper_jni.cpp` 与两个 CMake。
- Java 已完整读 53/94：App、Workspace、Gguf、SettingRule、LlmEngine、WhisperEngine、DeviceProfile、Tuning、Prefs、ModelPool、ModelDownload、ModelImport、Util、ModelCatalog、AudioDecode、Agent、ModelProfile、Prompt、Ledger、BrowserController、Guard、Research、OfficialSites、NetDiag、TextKit、BrowserView、tool/WebRender、AdBlock、tool/Tools、tool/SafePath、tool/Tool、tool/ToolCtx、tool/ToolEdit、CodeRunner、tool/ToolEditMany、tool/ToolFind、tool/ToolGrep、tool/ToolStat、tool/ToolMove、tool/ToolDelete、tool/ToolSubAgent、tool/DocText、tool/ToolDoc、ImageGen、ImageLocal、tool/ToolImageEdit、tool/ToolShot、Tts、tool/ToolSay、SelfCheck、SelfTest、AgentProbe、ModelCheck。
- 第三方 llama.cpp / whisper.cpp / stable-diffusion.cpp 整树未逐文件通读，最终报告必须保留此边界。

## 已确认的静态问题/矛盾（待全量读完后统一分级）

1. `ModelPool.runOnce` 固定把子模型答案截到 600 字；没有跟随设置，长代码/阅读结果会丢。
2. `ModelPool.selfTest` 只要配置了路径并调用过 `runOnce` 就增加 tested，即使返回的是 `✗`，最后仍可能写“加载/推理/卸载链路正常 ✅”。
3. `ModelPool.acquire` 视觉投影器挂载失败写入 `lastReason` 后，又被末尾 `lastReason="ok"` 覆盖。
4. `ModelPool.runOnce` 始终调用纯文本 `e.start(...)`，没有图片路径入口；vision 角色即使挂上 mmproj，该执行入口也没有真正送图。
5. `Prefs.scanMmproj` 在主模型规模已知但目录没有同规模 mmproj 时，仍可能选同族不同规模的文件；`mmprojPathAuto` 没有对扫描结果再做 `fitsModel`，与“族和规模都配套”的注释不符。
6. `ModelDownload`/`Util.download` 只按最小字节数和 GGUF 魔数验收，没有将实际下载字节数与 Content-Length 对比，也没有哈希/完整文件结构校验；大于最小值的截断文件仍可能被判成功。替换旧模型前先删旧文件，重命名失败会丢旧模型。
7. `ModelImport.copy` 直接覆盖同目标名文件；导入失败后删除目标文件，可能连同导入前已存在的有效同名模型一起删掉。`warnOnly=true` 且文件小于 minBytes 时走警告分支，会跳过后面的 GGUF 魔数检查。
8. `WhisperEngine.load` 把线程固定夹到 16；`LlmEngine.load` 批大小固定封顶 1024，原生侧另有 2048/512 限制，均需要纳入“设置是否真正控制性能”的专项结论。
9. `AudioDecode.decodeUri` 用目标采样率计算 maxFrames，却在重采样前按源采样率存入和截断，非 16k 输入的实际时长上限会算错；另有固定 120 秒解码看门狗，触发后返回部分内容且不加截断说明。
10. `Agent.quickAnswerOnce` 接收图片路径，但不挂投影器、不插入媒体 marker；只有引擎此前已挂好视觉时才可能走带图原生调用，否则 `LlmEngine` 静默退成纯文本。需在所有 quickAnswer 调用点标影响面。
11. `Agent.loop` 达到最大工具步数后只发一条提示，不生成/提交最终答案。
12. 同一轮同时有图和原生音频时，图片 marker 与音频 marker 都可能插入用户消息，最后却只送音频；可能造成媒体占位符数量与实际媒体不一致。跨工具调用后 turnImage/turnAudio 已清空，后续模型轮次不再带本轮媒体。
13. `mmprojForTurn` 只要“原生音频”开启且存在音频 mmproj，就连纯图片轮也优先选音频投影器；独立音频投影器可能挡住图片能力。图音同时需要时，`ensureProjector` 也可能因视觉已可用而提前返回。
14. 新提问的重复检测提示“本轮重新核实、不复用旧结论”，但 RESEARCH 对同 query 在缓存期内仍直接复用旧结果，且没有强制刷新，行为和提示相矛盾。
15. `autoRunIfAsked` 在同名文件存在时只改成一次 `auto_` 前缀；若该文件也存在，仍直接覆盖。
16. `ensureModel` 在引擎已加载时直接返回，是否导致设置页改模型/上下文/线程不生效，需要追设置保存与卸载调用点后定性。
17. `ModelCatalog.java` 注释声称全部链接于当天逐条 HEAD 实测，这属于源码中的声明，不是本轮证据；所有条目、型号能力与兼容性需要重新联网/请求核实，不能直接采信。
18. README 仍为 0.4.1/402，Manifest 已为 422/0.5.11；llama CMake 注释称音频关闭，但 JNI 有音频输入实现，均为文档/注释与实现不一致。
19. `Agent.needsFacts` 的强制事实核对只覆盖固定关键词和 2025–2027 固定年份；它不是“所有回答防编造”的完整机制。最终结论需结合 Research.verify 的覆盖范围说明，不能夸大。
20. 原生 `n_ubatch` 上限 512、向量默认上下文 512、长文本直接截断，需要结合向量模型目录中“长文/新模型”宣传判定兼容性，不能把可加载等同于能发挥模型能力。
21. `BrowserController`/`Research` 多处 HTTP 抓取没有统一检查响应状态，404/反爬错误页达到长度阈值后也可能成为证据；`Util.httpGet` 本身只返回正文，不区分 HTTP 成功与失败。
22. `Guard.checkRedirect` 在自动跟随跳转后才检查最终地址，请求已经发出；部分 `Research.readPage` 调用还没有初始 Guard。不能把它描述成完整的请求前 SSRF 防护。WebView 抓页与 `WebRender` 也可继续跟随页面跳转。
23. 普通 SEARCH 与深度研究走不同解析路径：hn/so/githubrel/searx 等在普通 `searchItems` 中没有各自 JSON/RSS 解析，可能空结果；部分普通引擎 URL 还会退回必应。
24. 深度研究无论用户选哪个引擎，都会额外并发 Bing/Bing RSS，常加 DDG；`wantsRepo = needVersion || !p.first.isEmpty()` 使几乎所有非空问题还触发 GitHub 仓库/Release 查询，查询词会发往额外服务。
25. `githubReleaseItems` 只按星数挑仓库；`Research.githubRelease` 也只要求 full_name 含关键词，均不能证明是官方仓库，却会给一手源高分/权重。
26. `Research` 搜索/整体预算有 25 秒、45 秒、600 秒等固定限制，证据块另有单段 2000、总量 24000 字固定上限，和用户“设置决定性能”的要求不一致。
27. `searchWithTimeout` 超时只 return，后台线程仍可能继续等 WebView/HTTP；后续任务可能排队，不能宣称线程已停止。
28. `harvestLinks` 把链接锚文本固定写成空串，后续“按锚文本排序深挖”实际只能按 URL 打分。
29. `TextKit.passages` 无长度例外地丢弃任何含“登录/注册”的行，也会丢短行，可能把“修复登录崩溃”等真实发布说明删掉。
30. `Research.verify` 对无依据数字主要追加警告，仍保留原结论；重答一次后也可能带警告展示。它是风险标注，不是绝对防编造。
31. `WebRender` 只有打开、抽正文、截图，无点击/翻页/输入/自定义 JS 工具；`ToolShot` 固定 45 秒，且未做 Guard。
32. `ToolShot` 是 level 3，shot 会写 PNG 但不检查 toolWriteOn；内置 IMAGE、RUN 也不经过 level 2 写文件闸门。关闭“允许 AI 动文件”并不能覆盖这些写盘路径。
33. `CodeRunner` HTML 分支没有调用预览器，却直接返回 ok=true 和“已交给内置预览器渲染”；属于明确假成功。
34. 沙箱不可用时 CodeRunner 退回 `/system/bin/sh`，只设 cwd，不限制命令访问其他应用可读路径/网络，与“全部限制在工作区”注释不符。超时也只杀父进程，未证明能杀完整进程树。
35. `ToolCtx.writeText` 先删旧文件再 rename，失败时直接覆盖，非原子替换，可能丢旧内容；`ToolMove force` 也先删目标，源移动失败会丢目标，复制后源删除失败仍报告“已移动”。
36. `ToolFind/GREP/STAT` 使用 4000 文件等内部截断，STAT 目录只递归 4 层却报“文件数/总大小”，没有完整说明扫描边界；大项目可能出现漏报。
37. `DocText` 对 PPTX/XLSX 使用字符串排序，slide10/sheet10 会排在 2 前且重新编号，页/表顺序错误；所有 ZIP/XML/纯文本先无上限读进内存，再截 12000 字，存在大文件/zip 膨胀 OOM 风险。
38. PDF 并非“通常没有文字层”；当前实现只是未支持 PDF，ToolDoc 的说明理由不准确。
39. `ImageLocal.model` 自动扫描顺序是通用 models 在 models/sd 前，且接受任意 GGUF，可能拿聊天模型当扩散模型。`available` 不检查 ready 中的 Android 版本限制，generate 也不执行该限制。
40. 本地出图 Java 命令行只传 `--model` 和可选 `--vae`，没有文本编码器/独立 diffusion/LoRA/offload 等参数；目录里的多文件新架构不能据此认定已兼容。
41. 在线出图只按 >=512 字节验收，未解码校验，错误 HTML/大图截断仍可能当图片成功；异常时 >=512 字节的半截文件也不会删除。在线尺寸固定封顶 2048。
42. IMGEDIT 非 crop 操作统一最长边降采样到 4096，rotate/gray/watermark/convert 会静默降低原图分辨率；未知 op 仍按无操作成功返回。
43. SAY 固定 600 字、90 秒，输出文件按秒命名且先删同名旧文件；系统 TTS 是否离线取决于引擎/语音包，不能绝对承诺离线。
44. `SelfTest.code` 会覆盖 hello.js，并可能执行用户已有 hello.c/demo.py，测试后不清场；只用退出码，不断言预期输出。
45. `AgentProbe.videoSelfTest` 只要抽到帧或转写非空就写“视频线跑通 ✅”，即使没有视觉模型、没有一帧描述也可通过。
46. 音频自检的原生音频仍固定 240 秒总限、150 秒空闲限，未跟随生成超时设置；视频每帧默认也有固定 300 秒。
47. 长音频按 60 秒硬切、无重叠，SRT 把整段文本铺满 60 秒，并非实际语音时间轴。
48. `ModelCheck` 判断“同一已加载模型”只比较文件大小±5%，没有比较路径；不同模型同大小会误用旧元数据。
49. `ModelCheck.betterThan` 只扫内置 models 顶层、按大小预选最多 8 个，候选评分也没有真正核算 8192 KV 是否装得下，却可能得出“本机没有更合适的现成模型”。
50. `AdBlock.cssRuleCount` 统计的是全局选择器数+有规则的域名数，不是实际修饰规则总条数，UI 数量不准确；在线同步同样未严格校验 HTTP 状态。
51. `ToolSubAgent` 声称“结果原样交回”，实际 ModelPool 固定截 600 字；vision 角色帮助写“看画面”，工具却没有图片参数，和纯文本 runOnce 组合后无法完成该承诺。

## 待继续追踪

- 设置页每个设置键是否都有读取点，保存后是否真正重载/同步。
- quickAnswer 的拍照取字、通知摘要、纪要、翻译等全部调用点。
- 本地 API、沙箱、知识库、记忆、备份、分享、通知与小组件的真实闭环。
- 所有 UI 声明能力和 Host 接口是否真正落到实现。
- 源码版本 422 与最后 APK 421 的差异；最终构建后重新读包内版本。
