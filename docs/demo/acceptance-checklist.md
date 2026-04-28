# 最终验收清单

## 页面可访问

- [ ] 首页 `#/` 可访问并显示案例库。
- [ ] 管理页 `#/manage` 可访问，单条 URL 导入和批量 URL 导入可用。
- [ ] 详情页 `#/case/<case_id>` 显示来源名称、来源 URL、发布时间和正文。
- [ ] AI 切片页 `#/slice/<case_id>` 显示 provider、model、run_id 和 validation。
- [ ] 文章审查页 `#/audit/<case_id>` 可生成和展示多主张证据矩阵。
- [ ] 多点卡片页 `#/audit-card/<case_id>` 可切换模板、选择 claims 并预览卡片。
- [ ] 人工评测页 `#/review` 可保存案例级审核状态。
- [ ] AI 链路页 `#/runs` 可展示 LLM 和多模态 run。

## 模型与运行

- [ ] mock provider 可完整跑通主流程。
- [ ] 本地 OpenAI-compatible 代理可用于文本 LLM 切片和文章审查。
- [ ] `START_ALL.cmd` 同时设置 `LLM_PROVIDER=openai_compatible` 和 `MULTIMODAL_PROVIDER=openai_compatible`，且不打印 API key。
- [ ] 本地代理缺 key、缺 model、远程 base URL 或 schema invalid 时返回可读错误。
- [ ] 多模态 diagnostics 能区分文本 chat 可用与图片 payload 不支持；不支持 OpenAI `image_url` 时显示 `image_payload_unsupported`。

## 来源与证据

- [ ] 每条案例都显示来源 URL、来源名称和发布时间。
- [ ] URL 导入结果默认 `source_status: pending_review`。
- [ ] 批量 URL 导入不会自动调用 LLM。
- [ ] 文章审查中每条 claim 保留原文片段、证据状态、问题类型和 evidence points。
- [ ] 证据不足的 claim 显示 `insufficient` 或 `out_of_scope`，不能被写成最终反驳。

## 人工复核

- [ ] 案例级 review 可保存并刷新后恢复。
- [ ] 主张级 claim review 可保存并刷新后恢复。
- [ ] `approved` 只表示结构化结果通过人工校验，不表示 AI 判断真假。
- [ ] 未复核、需要修改或拒绝的内容仍显示 `needs_human_review: true`。

## 卡片与导出

- [ ] 单条卡片和多点辟谣卡都保留来源提示。
- [ ] PNG 导出图包含来源名称、来源 URL、复核状态和 AI 边界文案。
- [ ] 原始谣言或待核对说法不会作为最大标题无上下文传播。
- [ ] pending / rejected claim 不会被当作已确认结论写入卡片主内容。

## 安全与脱敏

- [ ] `/lib/*`、`/AGENTS.md`、`/package.json`、`/data/runtime-store.json` 不被静态访问。
- [ ] run log 不泄露 API key、Authorization、token、secret 或图片 base64。
- [ ] 前端错误摘要对 JSON 风格 key/token/secret 字段脱敏。
- [ ] 图片、OCR、聊天截图和用户输入只作为待核对材料，不作为权威结论。
- [ ] 页面持续说明：AI 是结构化转译助手，不是独立真假裁判。
## Pending Article Evidence Flow

- [ ] 首页“检查一篇文章中的可疑说法”可以创建 pending 待审文章。
- [ ] 用户粘贴文章不会被标记为 verified。
- [ ] 本地 evidence matching 只检索 verified 案例库。
- [ ] matched evidence candidate 显示为证据候选，不是自动真假判断。
- [ ] accepted candidate 不等于 approved claim。
- [ ] rejected / needs_more_evidence 会阻止 PNG 导出。
- [ ] 没有联网检索、没有 RAG、没有自动判真假。
- [ ] `npm.cmd run verify:pending-article` 通过。
