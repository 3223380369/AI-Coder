# 0.3.40 研究管线拆分

## 为什么动它

`core/research.js` 在 0.3.39 时是 64.7 KB / 1194 行，是源码里最大的热点。它同时承担五类职责：查询清洗、HTML 与 URL 解析、十多个搜索源适配、实时数据接口、研究编排和引用校验。任何一类变化都要改同一个文件，新增一个搜索源也要理解整个研究循环。

## 联网研究结论

- 深度研究系统应把“规划、检索、抽取、引用核验”拆成明确阶段；引用核验是确定性的后处理，不应和生成混在一起。NVIDIA 的深研架构把编排、检索子智能体和引用校验分开，并维护来源注册表。<RichMediaReference>["https://docs.nvidia.com/aiq-blueprint/2.1.0/architecture/agents/deep-researcher.html"]</RichMediaReference>
- 模块边界应围绕“一起变化的代码”划分；配置阶段与使用阶段要分离，组件不应知道自己被谁装配。<RichMediaReference>["https://martinfowler.com.cn/articles/refactoring-dependencies.html"]</RichMediaReference>
- 端口与适配器模式适合这里：研究编排依赖“取文本”和“搜索源”这两个能力，具体站点解析属于边缘适配器，不应反向依赖编排。<RichMediaReference>["https://skillmd.com/skills/livelybug/hexagonal-architecture"]</RichMediaReference>
- 搜索源适配器应只负责请求构造、响应解析和统一条目形状；打分、去重、正文截断、引用校验留在编排层。<RichMediaReference>["https://docs.langchain.com/oss/javascript/deepagents/deep-research","http://people.csail.mit.edu/hari/papers/p193.pdf"]</RichMediaReference>

## 拆分结果

### `core/research-text.js`（181 行）

查询归一化、日期剥离、中文疑问壳清理、实体词提取、HTML 正文提取、URL 规范化、跟踪参数清理、域名与内网地址判断、文本截断。

### `core/research-engines.js`（351 行）

Bing、360、DuckDuckGo、SearXNG、Hacker News、Stack Overflow、GitHub、arXiv、Semantic Scholar、OpenAlex、PubMed 的请求与解析。对外只暴露 `searchSource(source, query, page, opts)`，`opts` 只包含 `fetchText` 和 `settings`。

### `core/research-realtime.js`（120 行）

Frankfurter 汇率、Gold API 金价、Open-Meteo 天气。保留原来的 10 分钟失败缓存和“最近一次成功数据”回退。

### `core/research.js`（571 行 / 31.7 KB）

只保留研究编排：来源选择、并发抓取、评分、去重、内容农场过滤、正文截取、GitHub 证据、官方文档探测、重排、引用校验和台账。原有导出全部保持不变，调用方不需要改。

## 结果对比

- `core/research.js`：64.7 KB / 1194 行 → **31.7 KB / 571 行**，减少约 51%。
- 新增三个模块合计约 33.7 KB，但每个模块职责单一，最大单文件 17.7 KB。
- 研究模块已退出“最大热点”前五；当前热点变为 `renderer/styles.css` 约 62 KB、`main.js` 约 60 KB、`renderer/app.js` 约 56 KB、`core/agent.js` 约 55 KB、`core/model-advisor.js` 约 40 KB。
- 结构体检：121 个文件、40 个工具文件、11 个渲染模块；超过 100 KB 文件 0 个；无循环依赖、无层边界违规。

## 验证

- 新增 `test/research-modules.test.js`：查询清洗、跟踪参数清理、正文去导航、SearXNG 适配、缺少地址报错、未知来源返回空、天气与汇率假接口、主模块重新导出。
- 全量测试脚本从 52 个增加到 **53 个**，全部通过。
- 审计：288 个 JS 文件、40 个工具、276 个设置字段通过。
- 真实联网回归：查询“OpenAlex 官方文档 API”，Bing 10 条、GitHub 10 条，8.8 秒内完成；最终保留 3 条，其中 `docs.openalex.org` 被识别为官方文档并抓到 1097 字正文，两个 GitHub 仓库各抓到 2000 字正文，无抓取问题。
- 这次没有改界面代码；打包版仍需按惯例做启动、设置和真实对话验收。

## 打包版

- 安装包：`D:\codeagent\pc\dist\AI码匠-0.3.40-win-x64.exe`
- 大小：389,935,443 字节
- 生成时间：2026-12-18 21:36:29
- SHA-256：`CC18A12E48C5DE5E9CB72498E79D1090249C2E61E059C6BED05BCDC9674988D2`
- 包内版本 0.3.40，`research-text.js`、`research-engines.js`、`research-realtime.js` 均已进入安装包。
- 打包版前台核验：底部版本 `v0.3.40`；设置卡 11 个、角色矩阵 13 格。
- 从打包版界面直接调用研究通道，查询“OpenAlex 官方文档 API”返回 5 条：`docs.openalex.org` 1097 字、两个 GitHub 仓库 4161 / 1965 字、360 与 Bing 各一条。Bing 30 条、360 21 条、GitHub 30 条，来源台账正常。
- DuckDuckGo 三页均在约 9 秒超时，台账记录为中止；其余来源正常，最终结果未受影响。这是外部站点超时，不是拆分引入的回退。
- 真实中文对话“只回复两个字：研究”返回“研究”，运行状态为“完成”，运行时异常 0。

