# 答辩演示脚本

## 30 秒项目介绍

“谣言切片实验室 AI”不是让 AI 判断真假，而是把权威来源文章转成可追溯、可复核、可设计的信息结构。系统把一篇文章拆成多个可核查主张，标注证据状态和问题类型，再生成适合传播的多点辟谣卡。

## 1 分钟数据导入演示

1. 打开 `http://localhost:4173/#/manage`。
2. 展示单条 URL 导入和批量 URL 导入。
3. 强调只支持指定 allowlist 权威来源，不做全网爬虫。
4. 说明新增案例默认是 `pending_review` 和 `needs_human_review: true`。
5. 如使用一键脚本，说明 `START_ALL.cmd` 会同时配置 `LLM_PROVIDER=openai_compatible` 和 `MULTIMODAL_PROVIDER=openai_compatible`；图片链路仍以 diagnostics 为准，若不支持 `image_url` 会显示 `image_payload_unsupported`。

## 1 分钟文章审查演示

1. 从首页进入一个案例。
2. 点击“文章审查”进入 `#/audit/<case_id>`。
3. 点击“生成文章审查”。
4. 展示总主张数、证据状态分布、风险摘要和证据矩阵。
5. 强调文章审查不是 AI 判断整篇文章真假，证据不足的 claim 不能生成最终反驳。

## 1 分钟主张级复核演示

1. 在文章审查页选择一条 claim。
2. 修改复核状态、证据检查、文案检查并填写备注。
3. 保存后刷新页面，展示复核状态被持久化。
4. 说明 `approved` 只表示该 claim 的结构化审查通过人工复核，不表示 AI 独立判断真假。

## 1 分钟多点卡片生成演示

1. 从文章审查页点击“多点辟谣卡”。
2. 切换 `Claim Matrix`、`Top Risks`、`Evidence Checklist` 模板。
3. 勾选要进入卡片的 claims。
4. 展示 pending / insufficient claim 只能进入待复核或证据不足提示，不能被写成最终结论。
5. 点击导出前检查，再导出 PNG。

## 30 秒 AI 链路解释

1. 打开 `http://localhost:4173/#/runs`。
2. 展示 run_id、provider、model、prompt、raw output、parsed result 和 validation。
3. 展示 `schema_error`、`missing_api_key` 或 `image_payload_unsupported` 等错误如何被记录。
4. 强调 validation 通过不代表可发布，仍需人工复核。

## 30 秒社会价值总结

本项目把辟谣工作从“给出一句结论”推进到“逐条主张、逐条证据、逐条复核”。它适合课堂、科普机构和内容设计流程，用于把权威材料转化为可解释、可追溯、可传播的公共信息设计成果。

## 首页待审文章 evidence matching 演示

1. 打开首页“检查一篇文章中的可疑说法”。
2. 粘贴一段待审文章，说明用户粘贴内容默认是 pending，不是 verified。
3. 进入文章审查页后，说明本地 evidence matching 只检索 verified 案例库。
4. 如果出现 matched evidence candidate，强调它只是证据候选，不是自动真假判断。
5. 展示主张级复核：accepted candidate 不等于 approved claim，reviewer 仍要单独确认 claim 是否通过。
6. 展示导出边界：rejected / needs_more_evidence 会阻止 PNG 导出。
7. 说明本流程没有联网检索、没有 RAG、没有自动判真假。

命令行自检：

```powershell
npm.cmd run verify:pending-article
```
