# 答辩截图清单

截图应服务于“来源材料 -> AI 切片 -> 多主张审查 -> 主张级复核 -> 多点卡片 -> AI 链路”的说明，不做营销页式包装。每张截图都要能看到权威来源、`needs_human_review` 或“不是 AI 独立判断真假”等边界。

| 截图 | URL | 必须出现的信息 | 答辩用途 |
| --- | --- | --- | --- |
| 首页案例库 | `#/` | dashboard、来源状态、材料粒度、推荐演示流程、AI 不是独立真假裁判。 | 说明项目不是单页 demo，而是可筛选的案例库工作台。 |
| 详情页 | `#/case/case_verified_bone_soup_001` | 权威来源 URL、source_title、source_material_type、人工整理摘要 / 原文节选说明。 | 说明数据来源可追溯，并区分全文、节选、摘要。 |
| 管理页 | `#/manage` | URL 导入、批量 URL 导入、多模态 diagnostics、图片/OCR 待核对说明。 | 说明数据入口和图片链路降级策略。 |
| LLM diagnostics | `#/runs` | provider、model、text_chat、image_input capability，不显示 API key。 | 说明 mock / openai_compatible / 多模态能力边界。 |
| 文章审查页 | `#/audit/case_verified_bone_soup_001` | 多主张审查矩阵、evidence_status、问题类型、证据不足提示。 | 说明多主张审查如何拆解文章，而不是整篇判真假。 |
| 主张级复核 | `#/audit/case_verified_bone_soup_001` | claim review 控件、approved / pending / needs_revision 状态、人工复核说明。 | 说明传播物料必须经过 claim-level 人工复核。 |
| 多点卡片页 | `#/audit-card/case_verified_bone_soup_001` | 多点卡片预览、可导出 claim 与待复核 claim 分区、来源提示。 | 说明多点卡片只导出 approved + evidence-backed claim。 |
| PNG 导出结果 | 导出文件 | 来源名称、来源 URL、needs_human_review、不是 AI 独立判断真假。 | 展示最终信息设计成果和安全边界。 |
| AI 链路页 | `#/runs?run_id=<run_id>` | input、prompt、raw output、schema validation、human review pipeline。 | 解释来源材料如何经过 Prompt、模型输出和 schema validation。 |

## 自动截图

运行：

```powershell
npm.cmd run verify:browser
```

脚本会在 mock 模式下检查 desktop 与窄屏 viewport，不会自动调用真实模型，并把截图保存到 `artifacts/screenshots/`。该目录已加入 `.gitignore`，截图用于本地答辩准备，不作为核心数据文件提交。

## 截图边界

- 不要把谣言原文作为最大标题无上下文展示。
- 不要截取包含真实 API key、base64 原图或本地敏感路径的调试信息。
- 如果本地图片代理返回 `image_payload_unsupported`，应如实展示“文本可用不代表图片输入可用”。
- Grounded Evidence 相关说明要保留：图片/OCR 是待核对材料，权威来源才是卡片和审查的依据。
