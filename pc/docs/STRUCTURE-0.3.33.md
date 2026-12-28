# 0.3.33 渲染层结构：消息渲染独立

## 为什么拆

`renderer/app.js` 里混着两件不同的事：一是模型能力编排、设置持久化、IPC；二是把模型输出变成消息 DOM、Markdown、工具轨迹和图片/音频预览。后者是纯展示，且是唯一大量拼接 HTML 的地方，和 Agent 主流程耦合在一起会让安全审计和 UI 调整互相拖累。

这次按“分离呈现”处理：展示层独立成模块，主流程只调用它的结果，不关心它怎么生成 DOM；模块也不反向调用 Agent 逻辑，只通过注入的“朗读、重试、滚动、提示”回调回到主流程。<RichMediaReference>["https://martinfowler.com/eaaDev/SeparatedPresentation.html"]</RichMediaReference>

另一个理由是转义边界。OWASP 要求按输出上下文编码，HTML 正文要转义 `& < > " '`，能用 `textContent` 就不要用 `innerHTML`。之前这些规则散在主文件各处，现在消息 HTML 只在一个模块里产生，审计面从整个主脚本收窄到一个文件。<RichMediaReference>["https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet","https://developer.mozilla.org/en-US/docs/Web/Security/Attacks/XSS"]</RichMediaReference>

## 结构

`renderer/modules/chat-render.js`（12.1 KB / 261 行）：

- 输入：`$`、`esc`、`state`、`toast`、`speak`、`retryMessage`、`scrollBottom`
- 对外：`cleanForDisplay`、`inline`、`mdTable`、`md`、`renderKbSources`、`renderToolMedia`、`renderTrajectory`、`ensureToolChip`、`attachToolDetail`、`addMessage`
- 负责：
  - 模型输出清洗（工具调用标记、来源编号残留）
  - Markdown 与表格渲染
  - 知识库来源、工具轨迹、工具产物
  - 消息气泡、时间、复制/朗读/重试动作
- 不负责：
  - 发送、流式事件、模型调用
  - 设置持久化、会话索引
  - 文件树、编辑器、引擎探测

`app.js`：

- 删除消息渲染实现，保留 `esc` 作为通用转义工具并注入。
- 通过 `ChatRender` 解构出同名函数，聊天流、历史回放、工具事件的调用点不变。
- 模块实例化放在 `esc` 之后，依赖的函数声明提升，不改变启动顺序。

`index.html`：

- `chat-render.js` 在 `model-roles.js` 之后、`engines.js` 之前加载，早于 `app.js`。

`test/renderer-modules.test.js`：

- 增加工厂、10 个方法、加载阶段无 DOM 访问的契约。
- 增加输出转义、链接协议限制、代码块转义、编号清洗、表格渲染断言。

## 行为保持

- 用户消息仍然只转义并按换行变 `<br>`。
- 助手消息仍然走清洗 → Markdown → 表格 → 转义 → 行内格式。
- 工具卡片仍然可点击展开参数和真实输出。
- 图片/视频/音频产物仍然按扩展名分组预览，最多 4 图、2 视频、2 音频。
- 任务轨迹仍然按 id 复用同一个容器。
- 消息时间、历史消息时间戳、复制/朗读/重试动作不变。

## 验证

- 语法：`app.js`、`chat-render.js` 通过。
- 模块契约：10 个方法齐全；加载阶段不访问 DOM。
- 安全断言：`<script>` 被转义；`javascript:` 不会生成链接；代码块内 `<` 被转义；表格正常生成。
- 结构体检：108 个文件、8 个渲染模块、无循环依赖、无层边界违规、无工具导出异常。
- 审计：274 个 JS 文件、276 个设置字段通过。
- 全量测试：49 个测试脚本通过。
- 开发版前台：
  - 助手消息标题、加粗正常，注入的 `<script>` 不产生脚本节点。
  - 用户消息换行生成 1 个 `<br>`。
  - 助手消息动作按钮 3 个。
  - 工具卡片显示“读文件 · 完成”，点击后出现参数与输出详情。
  - 任务轨迹 2 行，标题显示“已闭环”。
  - 工具图片产物 1 张，路径与替代文本正确。
  - 运行异常 0，错误日志 0。

`renderer/app.js` 从 130.9 KB / 2624 行降到 **120.3 KB / 2388 行**。

## 下一步

- 主文件剩余大头是设置表单：`fillSettings`、`collectSettings`、`markSettingsDirty`、`syncImageAutoSize` 仍占数百行。
- 设置拆分应先抽出字段定义与表单读写，再抽控件显隐规则；不能把设置对象持久化也搬走。
- `index.html` 仍有大量内联结构，后续按页面区块迁模板。
- 严格 CSP 未落地，Monaco AMD 的 `eval/new Function` 仍是阻塞项。
