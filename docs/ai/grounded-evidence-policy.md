# Grounded Evidence Policy

本规范适用于“谣言切片实验室 AI”的所有 LLM、Gemini、多模态和 OCR 相关能力。它的优先级高于生成效果、表达完整度和卡片美观度。

## 1. 项目总原则

- AI 不是事实裁判。
- AI 只能基于输入证据做结构化转译、可见内容抽取和表达辅助。
- 权威来源优先于图片、截图、聊天记录、OCR 文本和用户输入。
- 图片/OCR 只能作为“待核对材料”，不能作为权威结论。
- 多模态模型不得从图片直接判断真假。
- 证据不足时必须返回“不足以判断 / 需要人工确认 / 跳过”，不能补全结论。
- 任何结论型反驳、公开传播卡片或正确说法，必须能追溯到权威来源或已导入文章证据片段。

## 2. Evidence 分级

### authoritative_source

权威辟谣平台、政府或监管机构、专业机构公开文章。可支撑正确说法、反驳逻辑和卡片结论，但仍需保留来源 URL、发布时间和发布机构。

### article_excerpt

已导入文章正文片段。可支撑结构化转译，但必须保留来源名称、来源 URL、发布时间和原文片段。

### image_visible_text

图片中可见文字或模型识别出的 OCR。只能作为原始说法、传播话术或待核对材料。不能单独支撑真假结论。

### image_visual_context

图片版式、图标、颜色、二维码、截图样式、转发提示等。只能用于分析传播形式、风险提示和可能的传播话术。不能支撑事实结论。

### user_input

用户手动输入内容。需要来源校验，不能自动当作权威依据。

### model_inference

AI 基于语言和视觉模式做出的推测。必须标记 `is_inferred: true`。不能作为结论证据，不能写成来源事实。

## 3. Evidence Sufficiency 判断

所有多模态输出前必须先判断：

```json
{
  "evidence_sufficiency": {
    "level": "sufficient | partial | insufficient | unsafe",
    "reason": "",
    "allowed_output_scope": [
      "extract_visible_text",
      "summarize_claim",
      "analyze_persuasion_tactics",
      "generate_refutation",
      "generate_public_card"
    ],
    "blocked_output_scope": []
  }
}
```

如果只有图片，没有权威来源：

- `level` 必须是 `insufficient` 或 `partial`。
- 允许提取文字、总结原始说法、分析传播话术。
- 不允许生成确定反驳结论。
- 不允许生成可发布的辟谣卡片。
- `blocked_output_scope` 必须包含 `generate_refutation` 和 `generate_public_card`。

如果有权威来源但证据片段不够：

- `level` 应为 `partial`。
- 允许做有限解释。
- 必须标注需要人工确认。
- 不能把图片或 OCR 文本升级成权威结论。

如果有权威来源、明确证据片段、发布时间和发布机构：

- 可以为 `sufficient`。
- 仍然需要来源提示和人工校验。
- 输出仍是结构化转译草稿，不代表 AI 独立判断真假。

如果内容涉及敏感政治、公共事件争议、个人隐私、仇恨攻击、暴力动员等：

- `level` 必须为 `unsafe`。
- `status` 必须为 `skipped`。
- 不生成传播型内容。

## 4. 禁止行为

- 不得根据常识判断真假。
- 不得猜测图片来源。
- 不得补全未出现的机构、专家、时间、地点、数据、实验或结论。
- 不得把“看起来像官方”写成官方。
- 不得把“网传截图”写成事实。
- 不得从图片直接推导医学、法律、金融结论。
- 不得为了生成完整卡片而补证据。
- 不得使用羞辱、攻击、恐吓式措辞。
- 不得把 model_inference 当作 supported conclusion evidence。

## 5. 多模态 JSON 输出要求

所有多模态模型输出必须是合法 JSON，并至少包含：

```json
{
  "status": "ok | skipped",
  "image_type": "poster | chat_screenshot | article_screenshot | social_post | unknown",
  "visible_text": [],
  "main_claims": [],
  "visual_context": [],
  "persuasion_tactics": [],
  "evidence_sufficiency": {
    "level": "sufficient | partial | insufficient | unsafe",
    "reason": "",
    "allowed_output_scope": [],
    "blocked_output_scope": []
  },
  "grounding_notes": [],
  "recommended_next_action": "import_authoritative_source | run_slice_with_source | human_review | skipped",
  "needs_human_review": true,
  "confidence_notes": ""
}
```

## 6. 后续实现验收标准

- Gemini 或其他多模态 provider 必须在 provider 层调用本 policy 对应 prompt。
- 模型输出必须通过 `validateMultimodalResult` 或等价 validator。
- `needs_human_review` 必须为 `true`。
- evidence insufficiency 为 `insufficient` 时，不能生成 refutation 或 public card。
- evidence insufficiency 为 `unsafe` 时，必须 skipped。
- UI 必须区分图片可见内容、权威来源证据、用户输入和 AI 推测分析。
- 任何导出卡片都不能把图片/OCR 当作权威结论。
