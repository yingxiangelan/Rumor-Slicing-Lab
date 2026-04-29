# 谣言切片实验室 AI

[![zread](https://img.shields.io/badge/Ask_Zread-_.svg?style=flat&color=00b0aa&labelColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTYiIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPHBhdGggZD0iTTQuOTYxNTYgMS42MDAxSDIuMjQxNTZDMS44ODgxIDEuNjAwMSAxLjYwMTU2IDEuODg2NjQgMS42MDE1NiAyLjI0MDFWNC45NjAxQzEuNjAxNTYgNS4zMTM1NiAxLjg4ODEgNS42MDAxIDIuMjQxNTYgNS42MDAxSDQuOTYxNTZDNS4zMTUwMiA1LjYwMDEgNS42MDE1NiA1LjMxMzU2IDUuNjAxNTYgNC45NjAxVjIuMjQwMUM1LjYwMTU2IDEuODg2NjQgNS4zMTUwMiAxLjYwMDEgNC45NjE1NiAxLjYwMDFaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik00Ljk2MTU2IDEwLjM5OTlIMi4yNDE1NkMxLjg4ODEgMTAuMzk5OSAxLjYwMTU2IDEwLjY4NjQgMS42MDE1NiAxMS4wMzk5VjEzLjc1OTlDMS42MDE1NiAxNC4xMTM0IDEuODg4MSAxNC4zOTk5IDIuMjQxNTYgMTQuMzk5OUg0Ljk2MTU2QzUuMzE1MDIgMTQuMzk5OSA1LjYwMTU2IDE0LjExMzQgNS42MDE1NiAxMy43NTk5VjExLjAzOTlDNS42MDE1NiAxMC42ODY0IDUuMzE1MDIgMTAuMzk5OSA0Ljk2MTU2IDEwLjM5OTlaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik0xMy43NTg0IDEuNjAwMUgxMS4wMzg0QzEwLjY4NSAxLjYwMDEgMTAuMzk4NCAxLjg4NjY0IDEwLjM5ODQgMi4yNDAxVjQuOTYwMUMxMC4zOTg0IDUuMzEzNTYgMTAuNjg1IDUuNjAwMSAxMS4wMzg0IDUuNjAwMUgxMy43NTg0QzE0LjExMTkgNS42MDAxIDE0LjM5ODQgNS4zMTM1NiAxNC4zOTg0IDQuOTYwMVYyLjI0MDFDMTQuMzk4NCAxLjg4NjY0IDE0LjExMTkgMS42MDAxIDEzLjc1ODQgMS42MDAxWiIgZmlsbD0iI2ZmZiIvPgo8cGF0aCBkPSJNNCAxMkwxMiA0TDQgMTJaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik00IDEyTDEyIDQiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSIxLjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8L3N2Zz4K&logoColor=ffffff)](https://zread.ai/yingxiangelan/Rumor-Slicing-Lab)

面向网络可疑文章的多主张证据审查与辟谣信息设计平台。

本项目是两个月课程项目原型，不是通用真假判定平台。AI 的角色是把已有来源材料转成可检查的结构化结果，辅助人工复核和科普信息设计；它不独立裁判整篇文章或任意说法的真假。

## 给组员的第一版使用说明

如果只是想先跑起来、看看页面、熟悉答辩流程，直接双击项目根目录里的：

```text
START_FOR_TEAMMATE.cmd
```

这个入口使用 mock 模式，不需要 Gemini API、OpenAI API、本地代理或任何密钥。启动成功后浏览器会打开本地页面；如果没有自动打开，手动访问：

```text
http://localhost:4173/#/
```

推荐按这个顺序看：

1. 首页 `#/`：看“检查一篇文章中的可疑说法”、案例库和推荐入口。
2. 案例详情 `#/case/case_verified_bone_soup_001`：看来源、发布时间、证据片段。
3. 文章审查 `#/audit/case_verified_bone_soup_001`：看一篇文章如何被拆成多个可核查主张。
4. 卡片编辑 `#/audit-card/case_verified_bone_soup_001`：看如何选择已复核主张并导出 PNG。
5. AI 链路 `#/runs`：看输入、Prompt、模型输出、结构校验和人工复核记录。
6. 导入管理 `#/manage`：看 URL 导入、多模态诊断和图片材料入口。

如果双击启动失败，先检查：

```powershell
npm.cmd run setup:check
```

常见原因通常是没安装 Node.js，或 Node 版本太旧。项目要求 Node.js 22+，推荐 Node 24。

## 组员如何帮忙整理资料

目前最适合大家分工做的是“离线贡献案例包”，不是训练模型，也不是直接改数据库。

每个组员可以独立完成一个或多个案例包：

1. 复制 `data/contributed-cases/example-case.json`。
2. 放到自己的文件夹，例如：

```text
data/contributed-cases/你的名字/bone-soup-case.json
```

3. 填写 `title`、`source_name`、`source_url`、`raw_text`。
4. 至少填写 1 条 `evidence_points[].source_excerpt`，也就是原文中能追溯的证据片段。
5. 整理好后，把自己的 `data/contributed-cases/你的名字/` 文件夹发给负责人统一导入。

负责人导入时运行：

```powershell
npm.cmd run import:contributed
```

贡献案例导入后默认都是“待审核”，不会自动变成已核验来源。来源升为 verified 需要负责人或指定审核人单独执行来源审核，并且必须写 reviewer：

```powershell
npm.cmd run verify:contributed-case -- --id case_contributed_xxx --reviewer "审核人姓名"
```

普通组员暂时不要运行 `verify:contributed-case`，避免把未审核材料误升为已核验来源。

## 资料整理时不要做什么

- 不要把聊天截图、朋友圈截图、短视频转述、无来源网文当作权威来源。
- 不要自己把 `source_status` 写成 `verified`；导入脚本也会强制降级为 `pending_review`。
- 不要编造机构、专家、实验、数据、发布日期。
- 不要把自己的判断写成权威结论。
- 不要收集敏感政治、正在发酵的公共事件争议、地域攻击或群体攻击内容。
- 不要期待 AI 自动判断真假；本项目只做基于来源材料的结构化整理和人工复核辅助。

## 项目边界一句话

这个项目不是“AI 判真假平台”。它的核心是：把可追溯的权威辟谣材料整理成结构化证据，再辅助人工复核和信息设计。

## 核心流程

```text
导入文章
-> 文章审查
-> 主张级复核
-> 多点卡片
-> PNG 导出
-> AI 链路解释
```

完整答辩链路：

```text
导入文章
-> 文章级多主张证据审查
-> 主张级人工复核
-> 多点辟谣信息设计
-> 证据矩阵卡片 / PNG 导出
-> AI 链路解释
```

## 当前能力

- 案例库：展示 mock、pending_review、verified 等来源状态。
- URL 导入：支持单条和批量权威 URL 导入，复用 allowlist、重定向安全和解析规则。
- AI 切片：`/api/slice` 支持 mock、OpenAI 和 OpenAI-compatible 文本 provider。
- 文章审查：`/api/article-audit` 将一篇文章拆成多个可核查主张，标注证据状态、问题类型、推理说明和人工复核状态。
- 主张级复核：每条 claim 可单独保存审核状态、证据检查、文案检查和备注。
- 多点辟谣卡：从文章审查结果生成 Claim Matrix、Top Risks、Evidence Checklist 三类卡片。
- PNG 导出：前端 Canvas 导出，导出物必须保留来源提示、复核状态和“不是 AI 独立判断真假”的边界文案。
- 多模态诊断：支持 mock / Gemini / OpenAI-compatible 多模态 provider 的配置与能力诊断。
- AI 链路页：展示 LLM 和多模态 run 的 prompt、raw output、parsed result、validation、error 和 run id。
- 本地持久化：运行时案例、slice run、article audit、claim review、card draft 保存在 `data/runtime-store.json`。

## 现在怎么玩

### 无 API 的小组成员玩法

双击根目录的：

```text
START_FOR_TEAMMATE.cmd
```

它会先检查 Node、npm、浏览器和关键文件，再启动 mock demo。mock 模式不需要 Gemini API、OpenAI API、本地 Copilot 代理或任何密钥，适合组员先熟悉流程、截图和答辩演练。

推荐浏览顺序：

1. `#/`：看案例库、来源状态、材料粒度和推荐演示流程。
2. `#/case/case_verified_bone_soup_001`：看来源材料、发布信息、证据片段和“不是 AI 独立判断真假”的边界提示。
3. `#/audit/case_verified_bone_soup_001`：看文章级多主张审查矩阵，并逐条做 claim-level 人工复核。
4. `#/audit-card/case_verified_bone_soup_001`：把已通过人工复核且有证据支撑的 claim 生成多点辟谣卡，并导出 PNG。
5. `#/runs`：解释 AI 链路，包括输入、Prompt、模型输出、schema validation 和人工复核状态。
6. `#/manage`：演示单条 URL 导入、批量 URL 导入、多模态 diagnostics 和图片材料分析入口。

### 有本地 Gemini Flash 代理的玩法

运行：

```powershell
START_ALL.cmd
```

或手动设置 OpenAI-compatible 环境变量后运行 `npm.cmd run dev`。真实文本链路可用于：

- `#/slice/<case_id>`：生成结构化 AI 切片草稿。
- `#/audit/<case_id>`：生成文章级多主张审查草稿。
- `#/runs`：查看页面内触发的 run 记录。

注意：文本链路可用不代表图片输入可用。图片能力必须以 `#/manage` 的 multimodal diagnostics 为准；如果返回 `image_payload_unsupported`，只能说明当前代理不支持该图片请求体，不能伪装成多模态成功。

## 数据粒度说明

案例库会区分 `source_title`、展示用 `title` 和 `source_material_type`。`source_material_type=full_text` 表示保存了原文正文；`excerpt` 表示保存原文节选；`summary` 表示本地只保存人工整理摘要和短证据片段；`demo` 表示课堂演示材料。当前部分 verified 案例使用 `summary`，页面会显示“人工整理摘要 / 需答辩前复核原文”，不能把它说成完整原文。AI 只基于当前保存材料做结构化转译，不代表已覆盖原文全部内容。

## 页面入口

```text
http://localhost:4173/#/
http://localhost:4173/#/manage
http://localhost:4173/#/review
http://localhost:4173/#/runs
http://localhost:4173/#/case/<case_id>
http://localhost:4173/#/slice/<case_id>
http://localhost:4173/#/audit/<case_id>
http://localhost:4173/#/audit-card/<case_id>
http://localhost:4173/#/card/<case_id>
```

## 小组成员快速启动

本项目是 Node.js 本地原型，没有 Python 依赖，因此不提供 `requirements.txt`。依赖和脚本入口都在 `package.json`；组员只需要安装 Node.js 和浏览器即可运行 mock demo。

推荐环境：

- Node.js 22+，推荐 Node 24（见 `.node-version`）。
- Microsoft Edge 或 Google Chrome；如果浏览器不在默认位置，可设置 `BROWSER_EXECUTABLE`。

第一次启动前先检查环境：

```powershell
npm.cmd run setup:check
```

无本地 Copilot/Gemini 代理的组员使用 mock 模式：

```powershell
START_FOR_TEAMMATE.cmd
```

`START_FOR_TEAMMATE.cmd` 会先运行环境检查，再调用 `START_MOCK.cmd`，是推荐发给组员的双击入口。熟悉命令行的组员也可以直接运行：

```powershell
START_MOCK.cmd
```

有本地 OpenAI-compatible Copilot/Gemini Flash 代理的组员使用真实文本链路：

```powershell
START_ALL.cmd
```

常用验证命令：

```powershell
npm.cmd test
npm.cmd run verify:demo
npm.cmd run verify:browser
npm.cmd run verify:all
```

演示状态准备与清理：

```powershell
npm.cmd run seed:demo
npm.cmd run clean:demo
```

`START_FOR_TEAMMATE.cmd` 和 `START_MOCK.cmd` 都不依赖 `E:\gcli2api\copilot`，适合任何组员直接演示本地 mock 闭环。`START_ALL.cmd` 默认兼容本机 `E:\gcli2api\copilot`，也可以通过 `COPILOT_DIR`、`COPILOT_CMD`、`OPENAI_COMPATIBLE_BASE_URL` 和 `OPENAI_COMPATIBLE_MODEL` 覆盖配置。

## 启动方式

项目当前只使用 Node.js 内置能力。

```powershell
npm.cmd run dev
```

默认地址：

```text
http://localhost:4173
```

如果端口被占用：

```powershell
$env:PORT="4202"
npm.cmd run dev
```

也可以使用一键脚本启动项目和本地 OpenAI-compatible 代理包装脚本：

```powershell
.\START_ALL.cmd
```

`START_ALL.cmd` 会启动 `E:\gcli2api\copilot\START_GEMINI_FLASH_API.cmd`，同时把文本 LLM 和多模态 provider 都配置为本地 OpenAI-compatible 代理。脚本不会打印 API key，会等待 `http://127.0.0.1:%PORT%/` 可访问后再打开浏览器。

指定端口：

```powershell
.\START_ALL.cmd 4202
```

单独启动本地代理包装脚本：

```powershell
.\tools\copilot-proxy\START_LOCAL_PROXY.cmd
```

## 模型配置

默认模式为 mock，保证答辩时没有外部模型也能跑通：

```powershell
$env:LLM_PROVIDER="mock"
$env:MULTIMODAL_PROVIDER="mock"
npm.cmd run dev
```

文本 LLM 可使用本地 OpenAI-compatible 代理：

```powershell
$env:LLM_PROVIDER="openai_compatible"
$env:MULTIMODAL_PROVIDER="openai_compatible"
$env:OPENAI_COMPATIBLE_BASE_URL="http://127.0.0.1:4142/v1"
$env:OPENAI_COMPATIBLE_API_KEY="anything"
$env:OPENAI_COMPATIBLE_MODEL="gemini-3-flash-preview"
npm.cmd run dev
```

本地 Copilot / Gemini Flash 代理当前文本链路可用于 `/api/slice` 和 `/api/article-audit`。图片链路必须以 `#/manage` 中的 diagnostics 为准；如果代理不支持 OpenAI `image_url` 图片 payload，页面必须显示 `image_payload_unsupported`，不会伪装成图片多模态成功。

官方 Gemini / OpenAI provider 已预留后端 server-only 配置入口。API key 不得写入前端、文档真实值、runtime store 或 run log。

官方 Gemini 多模态 provider 预留配置：

```powershell
$env:MULTIMODAL_PROVIDER="gemini"
$env:GEMINI_API_KEY="<server-env-only>"
$env:GEMINI_MODEL="gemini-3.1-pro-preview"
npm.cmd run dev
```

该配置只应放在服务端环境变量中；图片、OCR 或截图内容仍只能作为待核对材料，不能当作权威来源。

## 真实本地模型验收

### 如何确认本地代理 4142 已启动

推荐先用一键脚本启动本地代理和项目：

```powershell
.\START_ALL.cmd
```

也可以手动启动代理后配置环境变量：

```powershell
$env:LLM_PROVIDER="openai_compatible"
$env:MULTIMODAL_PROVIDER="openai_compatible"
$env:OPENAI_COMPATIBLE_BASE_URL="http://127.0.0.1:4142/v1"
$env:OPENAI_COMPATIBLE_API_KEY="anything"
$env:OPENAI_COMPATIBLE_MODEL="gemini-3-flash-preview"
npm.cmd run dev
```

文本链路验收脚本：

```powershell
node scripts\verify-local-proxy-text-chat.mjs
node scripts\verify-local-llm-slice.mjs
node scripts\verify-local-article-audit.mjs
```

`verify-local-proxy-text-chat.mjs` 只做最小文本连通性检查，成功时应返回 `COPILOT_PROXY_OK`、model 和 base_url。`verify-local-llm-slice.mjs` 与 `verify-local-article-audit.mjs` 固定使用本地 OpenAI-compatible provider，不会 fallback 到 mock。成功时会输出 provider、model、run_id、validation、needs_human_review 和 schema warnings/errors 的脱敏摘要；如果本地代理未启动或模型输出不符合 schema，会返回清晰错误。

最近一次本机验收摘要（2026-04-25，本地代理 `http://127.0.0.1:4142/v1`）：

- `verify-local-proxy-text-chat.mjs`：`text_chat: ok`，返回 `COPILOT_PROXY_OK`。
- `verify-local-llm-slice.mjs`：`provider: openai_compatible`，`model: gemini-3-flash-preview`，`validation.valid: true`，`needs_human_review: true`。
- `verify-local-article-audit.mjs`：`provider: openai_compatible`，`model: gemini-3-flash-preview`，`validation.valid: true`，生成 3 条 claim，所有 claim 保持 `needs_human_review: true`。
- 以上摘要不包含 API key。页面 `#/runs` 的 run log 仍需从浏览器按钮触发，因为脚本和服务是不同 Node 进程。

文本 chat 可用不代表图片输入可用。图片能力仍以 `/api/multimodal/diagnostics` 或页面 diagnostics 为准；如果当前代理不支持 `image_url` 图片请求体，页面应显示 `image_payload_unsupported`。

脚本 run log 和页面 `#/runs` 中的 run log 属于不同 Node 进程内存。脚本用于命令行验收；如果要在页面看到真实 run，请在浏览器中点击 `#/slice/<case_id>` 或 `#/audit/<case_id>` 的生成按钮。

## 答辩示范状态

如需预置一条完整演示链路，可写入 runtime seed：

```powershell
node scripts\seed-demo-runtime.mjs
npm.cmd run dev
```

该脚本只写 `data/runtime-store.json` 中的 article audit 与 claim review，不修改 `data/mock-cases.json`。脚本默认不覆盖用户已有 runtime 数据；确需重置示范状态时使用 `--force`。seeded review 备注会明确写明“课程演示用人工复核样例”和“不代表 AI 独立判断真假”。

`#/runs` 中的 diagnostics 含义：

- `LLM_PROVIDER=mock`：只显示 mock 模式说明，不调用真实模型。
- `LLM_PROVIDER=openai_compatible`：检查本地 base_url、model、API key 和 text chat。
- `LLM_PROVIDER=openai`：只显示官方 provider 配置状态；本轮 diagnostics 不真实请求官方 OpenAI。

## Demo 自检

答辩前运行：

```powershell
npm.cmd test
npm.cmd run verify:demo
npm.cmd run verify:browser
```

`verify:demo` 会检查：

- README 和 demo 文档是否存在。
- `data/mock-cases.json` 是否至少有 5 条案例。
- 文章审查、多点卡片和 AI 链路页面是否存在。
- 静态服务是否仍不暴露 `/lib/*`、`/AGENTS.md`、`/package.json`、`/data/runtime-store.json`。
- 前端源码是否出现真实 key 模式。
- 页面源码是否保留“不是 AI 独立判断真假”、`needs_human_review`、`证据不足` 等边界文案。

`verify:browser` 会用 mock provider 启动本地测试服务并打开浏览器自动检查主要页面非空、无明显 console error，且不会自动触发 `/api/slice` 或 `/api/article-audit`，因此不会消耗真实模型额度。
脚本会同时检查 desktop 和窄屏 viewport，并把截图保存到 `artifacts/screenshots/`；该目录只用于本地答辩准备，已加入 `.gitignore`。

## 答辩材料

- `docs/demo/presentation-outline.md`：答辩讲稿提纲，覆盖项目定位、用户场景、核心流程、AI 链路和风险边界。
- `docs/demo/feature-matrix.md`：功能矩阵，说明每个模块是否 mock、是否接真实模型、验收方式和风险边界。
- `docs/demo/screenshot-checklist.md`：截图清单，确保首页、详情页、管理页、文章审查、多点卡片、PNG 导出和 AI 链路页都能支撑答辩。

## 后续 UI 重设计建议

当前前端是轻量 HTML/CSS/JS 原型，重点是流程闭环、证据链和安全边界。后续可以把 UI 重设计交给 Antigravity / Claude Opus 4.6 这类更擅长长上下文代码改造的模型，但建议把任务限定为“前端信息架构和交互体验重设计”，不要让它重写后端、schema 或 AI 安全规则。

前端重设计参考资料已整理到 `docs/design/frontend-skills/`：

- `docs/design/frontend-skills/README.md`：本项目如何使用这些 skill、Claude 阅读顺序、可改/不可改范围。
- `docs/design/frontend-skills/external/anthropic-frontend-design/SKILL.md`：用于避免模板化 AI 味，建立更明确的视觉方向。
- `docs/design/frontend-skills/external/microsoft-frontend-design-review/SKILL.md`：用于重设计后的 UI 审查。
- `docs/design/frontend-skills/source-manifest.json`：外部来源和本地路径清单。

可以重设计：

- 首页 dashboard、案例筛选和推荐演示流程。
- 详情页的信息层级和来源证据展示。
- 文章审查页的多主张矩阵、筛选、复核控件和状态反馈。
- 多点卡片页的模板选择、预览、导出前检查和 PNG 导出反馈。
- `#/runs` 的 AI pipeline、run log 展开方式和错误提示。
- `#/manage` 的 URL 导入、批量导入、多模态 diagnostics 和图片材料入口。

不要改动：

- `server.mjs` API 行为。
- `lib/schema/*` schema 和 grounded validation。
- `docs/ai/grounded-evidence-policy.md`。
- `needs_human_review`、`source_url`、`source_material_type`、claim-level review、PNG 导出必须 approved claim 等安全边界。
- 静态访问边界：`/lib/*`、`/AGENTS.md`、`/package.json`、`/data/runtime-store.json` 不能暴露。

建议给 UI 重设计模型的约束：

```text
只改 src/pages、src/components、src/styles.css 和必要的前端 core view-model。
不要改 server.mjs、lib/schema、lib/llm、lib/multimodal、data/mock-cases.json。
所有页面必须保留“不是 AI 独立判断真假”、来源提示、needs_human_review 和人工复核状态。
改完必须通过 npm.cmd test、npm.cmd run verify:demo、npm.cmd run verify:browser。
```

## 安全边界

- 不做全网爬虫和实时监控。
- 不做敏感政治、公共事件争议、地域冲突或个人隐私分析。
- 不把 OCR、截图、聊天记录或用户输入当作权威来源。
- 证据不足必须标注 `insufficient`、`needs_human_review` 或跳过。
- AI 输出默认是草稿，必须经过人工复核。
- `approved` 只表示结构化结果和表达通过人工校验，不表示 AI 独立判断真假。
- 卡片和 PNG 必须保留来源提示、复核状态和“不是 AI 独立判断真假”的边界文案。

## 首页待审文章证据匹配流程

首页首屏的“检查一篇文章中的可疑说法”用于演示 pending article evidence flow：

1. 用户粘贴文章标题和正文，点击进入文章证据工作台。
2. 系统只创建 `pending_review` 待审案例；用户粘贴文章默认是 pending，不是 verified，也不是权威来源。
3. 本地 evidence matching 只检索 verified 案例库，返回 matched evidence candidate。
4. matched candidate 只是证据候选，不是自动真假判断，也不会把用户文章升级为 verified。
5. accepted candidate 不等于 approved claim；人工 reviewer 仍必须单独把 claim-level review 标为 approved。
6. rejected / needs_more_evidence 会阻止 PNG 导出，避免未确认候选证据进入可传播卡片。
7. 当前没有联网检索、没有 RAG、没有自动判真假。

可用自检脚本：

```powershell
npm.cmd run verify:pending-article
```

## 组员离线贡献案例包

每个组员可以独立整理一个或多个本地 JSON 案例包，不需要云端协作或账号系统。复制：

```text
data/contributed-cases/example-case.json
```

改名后填写到 `data/contributed-cases/` 的任意子目录，例如：

```text
data/contributed-cases/member-a/food-safety-case.json
```

导入命令：

```powershell
npm.cmd run import:contributed
```

贡献包必填字段：

- `title`
- `source_name`
- `source_url`
- `raw_text`
- 至少 1 条 `evidence_points[].source_excerpt`

导入脚本会递归读取 `data/contributed-cases/**/*.json`，但会跳过 `example-case.json`。脚本按 `source_url` 去重，不覆盖已有案例，也不会覆盖已有 article audit、claim review、card draft 或 slice run。

所有贡献案例都会被写成：

- `source_status: "pending_review"`
- `needs_human_review: true`
- `review.status: "pending"`

即使组员在 JSON 里写了 `verified`，导入时也会降级为 `pending_review`。这是为了避免“组员整理材料”被误当成已经通过项目最终来源审核的权威案例。贡献包只是本地权威证据库候选数据，不是自动事实核查结果。

组员填写说明见 [data/contributed-cases/README.md](data/contributed-cases/README.md)。

## 测试

```powershell
npm.cmd test
```

测试覆盖：

- 数据结构和来源状态。
- URL 安全、重定向安全和批量 URL 导入。
- LLM / multimodal provider、schema 校验和 run log 脱敏。
- 本地 runtime store 持久化。
- 文章级多主张审查、主张级复核和多点卡片。
- 静态服务边界，确保 `/lib/*`、`/AGENTS.md`、`/package.json`、`/data/runtime-store.json` 不被静态暴露。

## 相关文档

- `AGENTS.md`：项目协作规范、MVP 边界和内容安全规则。
- `docs/ai/grounded-evidence-policy.md`：Grounded Evidence Policy。
- `docs/design/rumor-card-information-design.md`：辟谣卡片信息设计规范。
- `docs/design/frontend-skills/README.md`：前端重设计 skill 资料包与 Claude 阅读顺序。
- `docs/ai/local-openai-compatible-provider.md`：本地 OpenAI-compatible provider 说明。
- `docs/demo/demo-script.md`：答辩演示脚本。
- `docs/demo/acceptance-checklist.md`：最终验收清单。

## Runtime store and demo seed

Clean prototype startup:

```powershell
npm.cmd run dev
```

Demo startup with prepared article-audit and claim-review state:

```powershell
node scripts\seed-demo-runtime.mjs
npm.cmd run dev
```

Clean only the seeded demo audit/review state:

```powershell
node scripts\seed-demo-runtime.mjs --clean
```

Useful options:

```powershell
node scripts\seed-demo-runtime.mjs --force
node scripts\seed-demo-runtime.mjs --force --no-backup
```

`data/mock-cases.json` is the seed case library. `data/runtime-store.json` is local runtime state generated by the app or demo seed script. `data/runtime-store.example.json` documents the empty runtime structure. Backup files such as `data/runtime-store.json.backup-*` are local safety copies and should not be included in the final delivery package. The seeded review is a course demo sample, not expert review and not AI independent truth judgment.
