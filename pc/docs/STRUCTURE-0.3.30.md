# 0.3.30 结构优化：模型库领域模块

## 为什么拆这一块

`renderer/app.js` 里同时存在设置表单、模型扫描、模型库目录、模型下载、角色矩阵、引擎注册表和对话主流程。模型库这一段有自己的状态（目录快照、页码、每页数量、下载进度）和自己的边界（目录读取、下载、取消、选用），和设置页的表单结构不是同一类变化原因。把两者放在同一个文件里，会让任何一边的改动都扩大回归范围。

这次按“隐藏一个易变设计决定”来切，而不是按行数切：模型库模块只关心“目录里有什么、当前显示哪一页、哪个包正在下载、用户选了哪个包”；“某个角色应该写到哪个设置字段”仍留在 `app.js`，通过回调注入。这样模型库不需要知道设置页有多少字段，也不会反向依赖设置页 DOM。

## 研究依据

- Parnas 1972：模块应按“隐藏哪个设计决定”划分，而不是按处理步骤划分。模型库的目录、分页、下载进度属于同一类变化，设置槽位映射属于另一类变化。  
  https://dl.acm.org/doi/pdf/10.1145/361598.361623
- Ousterhout 的深模块观点：好模块是“简单接口 + 大量被隐藏的实现”，拆分要看是否真正降低整体复杂度，不能为了减小文件制造一堆浅模块。  
  https://www.web.stanford.edu/~ouster/cgi-bin/aposd2ndEdExtract.pdf
- Fowler 的绞杀榕模式：在稳定接缝上渐进替换，每步都能独立验证和回滚，不做一次性重写。  
  https://martinfowler.com/bliki/StranglerFigApplication.html
- Electron 安全文档：`file://` 页面无法使用 CSP HTTP 头，需要用页面 `meta` 标签设置 CSP；当前项目还没有严格 CSP，这次没有为了让警告消失而临时放宽策略。  
  https://www.electronjs.org/docs/latest/tutorial/security

## 新边界

`renderer/modules/model-library.js`：

- 内部状态：目录包列表、当前页、每页数量、每个包的下载进度。
- 对外动作：`bind()`、`refresh(force)`。
- 内部职责：目录读取、搜索过滤、分页、下载、取消、下载进度更新、卡片渲染。
- 不负责：把模型写入哪个设置字段、保存设置、刷新设置表单。

`renderer/app.js`：

- 保留 `useModelPack(pack, files)` 和 `useNearbyModel(pack, near)`，负责角色到设置槽位的映射。
- 通过 `onUsePack` / `onUseNearby` / `onDownloaded` 三个回调与模型库模块连接。
- `refreshModels()` 末尾调用 `ModelLibrary.refresh()`，启动时调用 `ModelLibrary.bind()`。

## 结果

- `renderer/app.js`：166.9 KB / 3295 行 → 158.3 KB / 3150 行。
- 新增 `renderer/modules/model-library.js`：10.4 KB / 201 行。
- 渲染模块从 4 个增加到 5 个，结构体检无循环依赖、无层边界违规、无加载契约异常。
- 全量 49 个测试脚本通过；IPC 契约仍为 102 个 handler、93 个调用、5 个事件。
- 真实页面验证：模型库显示 8 个包；搜索 `qwen` 后显示 7 / 8 个包；清空搜索恢复 8 个包；无运行时异常。
- 验证过程中发现并修复审计快照的竞态：同一毫秒内等长改写文件时，仅比较大小和 mtime 会漏检；快照现在同时记录 ctime，测试用不同文件长度保证确定性覆盖。

## 下一步

`renderer/app.js` 仍有约 161 KB，设置表单和模型扫描是下一块可以按领域继续拆的热点。严格 CSP 也仍未落地；在 Monaco 的 AMD 加载方式没有验证完之前，不会直接加 `unsafe-eval` 来“消警告”。
