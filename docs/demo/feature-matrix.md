# 功能矩阵

| 功能 | 页面 / API | 是否已实现 | 是否 mock | 是否接真实模型 | 验收方式 | 风险边界 |
| --- | --- | --- | --- | --- | --- | --- |
| 案例库 dashboard | `#/` | 是 | 否 | 不涉及 | `npm.cmd run verify:browser` | 显示权威来源、材料粒度和 `needs_human_review`，不是 AI 独立判断真假。 |
| 单条 URL 导入 | `#/manage`, `/api/import-url` | 是 | 否 | 不涉及 | 单条 allowlist URL 解析 | URL 导入结果默认 pending_review，不能自动 verified。 |
| 批量 URL 导入 | `#/manage`, `/api/import-urls` | 是 | 否 | 不涉及 | 逐条成功 / 失败结果 | 不是爬虫，只整理人工提供的权威来源 URL。 |
| AI 切片 | `#/slice/:id`, `/api/slice` | 是 | 默认 mock | 支持 OpenAI-compatible 文本模型 | schema validation + run log | validation 通过不代表可发布，仍需人工复核。 |
| 多主张审查 | `#/audit/:id`, `/api/article-audit` | 是 | 默认 mock | 支持 OpenAI-compatible 文本模型 | article audit schema | Grounded Evidence：证据不足不能生成结论型反驳。 |
| 主张级复核 | `#/audit/:id` | 是 | 否 | 不涉及 | runtime store 恢复 | approved 只表示人工复核通过，不是 AI 判真伪。 |
| 多点卡片 | `#/audit-card/:id` | 是 | 否 | 不涉及 | 导出前检查 + PNG | 只有 approved + evidence-backed claim 可导出。 |
| 本地 evidence matching | `#/`、`#/audit/:id`、`verify:pending-article` | 是 | 使用本地 verified 案例库 | 不调用真实模型 | `npm.cmd run verify:pending-article` | 只检索已核验案例；matched candidate 只是证据候选，不是自动真假判断；accepted candidate 不等于 approved claim；rejected / needs_more_evidence 会阻止 PNG 导出；没有联网检索、没有 RAG。 |
| 普通辟谣卡 | `#/card/:id` | 是 | 否 | 不涉及 | 模板切换和 PNG 导出 | 卡片必须包含来源和复核状态。 |
| 多模态诊断 | `#/manage`, `/api/multimodal/*` | 是 | 默认 mock | Gemini / OpenAI-compatible 预留 | diagnostics | 图片/OCR 不能作为权威来源。 |
| AI 链路页 | `#/runs` | 是 | 否 | 展示实际 run | 展开 prompt/raw output/validation | run log 脱敏，不展示 API key 或 base64 原图。 |

## 展示建议

答辩时优先选择已经具备权威来源、证据片段、article audit、claim review 和可导出多点卡片的案例。若模型处于 mock 模式，页面会明确显示当前是 mock；若本地真实模型可用，可从按钮触发真实 run，并在 AI 链路页查看 provider、model、run_id 和 schema validation。
