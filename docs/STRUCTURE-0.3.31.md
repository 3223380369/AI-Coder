# 0.3.31 结构优化：引擎面板领域模块

## 为什么拆这一块

`renderer/app.js` 里的引擎注册表、GPU 运行时包、探测和进度事件，与设置表单、模型库、角色矩阵是不同原因引起的变化。引擎增加一种运行时、GPU 包状态变化、探测字段变化，不应该要求改设置表单；设置表单增删字段，也不应该碰引擎卡片的渲染。Fowler 把这种“一个类因不同原因被反复修改”称为 Divergent Change，处理方式是找出同一类变化并用 Extract Class 收拢。  
http://ptgmedia.pearsoncmg.com/images/9780201485677/samplepages/0201485672.pdf

这次仍然按“隐藏设计决定”切：引擎模块拥有注册表快照、GPU 包列表、渲染、探测和 `engine:packProgress` 事件；设置对象和角色矩阵仍由 `app.js` 持有，通过回调用。模块不直接读设置页 DOM，也不把设置结构复制一份。

## 新边界

`renderer/modules/engines.js`：

- 内部状态：`snapshot`、`gpuPacks`、绑定标记。
- 对外动作：`bind()`、`refresh()`、`isRemoteActive()`、`gpuBackend()`。
- 内部职责：引擎列表、能力标签、GPU 包列表、启用/删除/安装、探测、进度事件。
- 不负责：设置对象持久化、角色矩阵刷新、设置表单填充。

`renderer/app.js`：

- 启动时调用 `EnginePanel.bind()`；设置刷新时调用 `EnginePanel.refresh()`。
- 发送消息时用 `EnginePanel.isRemoteActive()` 判断远程引擎。
- 收集设置时用 `EnginePanel.gpuBackend()` 保留原有 `custom` 语义。
- 通过 `onSettingsChanged` 和 `onRuntimeSettings` 两个回调接收保存结果，更新设置状态和运行时目录输入框。

## 结果

- `renderer/app.js`：158.3 KB / 3150 行 → 147 KB / 2930 行。
- 新增 `renderer/modules/engines.js`：13.7 KB / 275 行。
- 渲染模块从 5 个增加到 6 个；结构体检无循环依赖、无层边界违规、无加载契约异常。
- 全量 49 个测试脚本通过；IPC 契约仍为 102 个 handler、93 个调用、5 个事件。
- `engine:packProgress` 事件从主脚本迁到模块的 `bind()`，仍只注册一次。

## 真实验证

- 开发版：引擎面板 2 张卡片、GPU 包 5 张卡片；`EnginePanel` 暴露 4 个动作。
- 点击“探测当前引擎”后，提示从“探测只读…”变为“运行时 就绪 · 未加载 · GPU 设备已读取”。
- 点击已选用的“本地 llama.cpp”，设置仍为 `provider=local`、`engineId=auto`，无运行时异常。
- 当前 GPU 后端读取为 `vulkan`，与活动 GPU 包一致。

## 研究依据

- Parnas 1972：模块按隐藏的设计决定划分，不按处理步骤划分。  
  https://dl.acm.org/doi/pdf/10.1145/361598.361623
- Ousterhout：深模块是简单接口加大量隐藏实现，拆分要降低整体复杂度。  
  https://www.web.stanford.edu/~ouster/cgi-bin/aposd2ndEdExtract.pdf
- Fowler 绞杀榕：在稳定接缝上渐进替换，每步独立验证和回滚。  
  https://martinfowler.com/bliki/StranglerFigApplication.html
- Electron 安全文档：上下文隔离、进程沙箱和 CSP 是独立安全边界；渲染层能力应通过预加载桥暴露。  
  https://www.electronjs.org/zh/docs/latest/tutorial/security

## 下一步

`renderer/app.js` 仍有约 147 KB，最大的剩余块是设置表单收集、聊天渲染和角色矩阵。严格 CSP 仍未落地；Monaco 的 AMD 加载方式没有验证完之前，不会用 `unsafe-eval` 直接消警告。
