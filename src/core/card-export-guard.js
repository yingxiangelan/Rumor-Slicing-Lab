function clean(value) {
  return String(value ?? "").trim();
}

function hasText(value) {
  return clean(value).length > 0;
}

function issue(code, message, severity = "error") {
  return { code, message, severity };
}

function containsAny(text, tokens) {
  return tokens.some((token) => text.includes(token));
}

export function validateCardExport(draft = {}, renderedHtml = "") {
  const html = clean(renderedHtml);
  const errors = [];
  const warnings = [];

  if (!hasText(draft.sourceName) || !hasText(draft.sourceUrl)) {
    errors.push(issue(
      "missing_source",
      "导出前必须保留来源名称和来源 URL，卡片不能脱离来源传播。"
    ));
  }

  if (typeof draft.needsHumanReview !== "boolean") {
    errors.push(issue(
      "missing_review_status",
      "导出前必须保留 needs_human_review 布尔状态。"
    ));
  }

  if (!hasText(draft.title)) {
    errors.push(issue(
      "empty_title",
      "卡片标题不能为空；标题应优先表达正确说法、核对建议或证据结论。"
    ));
  }

  if (!hasText(draft.body)) {
    errors.push(issue(
      "empty_body",
      "卡片正文不能为空；正文应说明这是基于来源材料的结构化转译。"
    ));
  }

  if (!hasText(draft.evidenceText)) {
    errors.push(issue(
      "evidence_insufficient",
      "关键证据不能为空；没有证据时必须明确写“证据不足”或“需要人工确认”。"
    ));
  }

  if (!html.includes("来源提示")) {
    errors.push(issue(
      "missing_source",
      "卡片预览中缺少“来源提示”，导出物料必须带可追溯来源。"
    ));
  }

  if (!containsAny(html, ["needs_human_review", "复核状态"])) {
    errors.push(issue(
      "missing_review_status",
      "卡片预览中缺少复核状态，不能让用户误以为待复核内容已经通过。"
    ));
  }

  if (!html.includes("不是 AI 独立判断真假")) {
    errors.push(issue(
      "missing_ai_boundary",
      "卡片预览中必须说明这不是 AI 独立判断真假。"
    ));
  }

  if (!containsAny(html, ["原始说法", "待核对说法"])) {
    errors.push(issue(
      "rumor_overemphasized",
      "卡片必须把谣言原文标记为“原始说法”或“待核对说法”，避免放大传播。"
    ));
  }

  if (draft.needsHumanReview === true) {
    warnings.push(issue(
      "pending_review",
      "该案例仍需人工确认；即使可预览，也不应直接作为可发布 PNG 传播。",
      "warning"
    ));
  }

  if (/证据不足|需要人工确认/.test(clean(draft.evidenceText))) {
    warnings.push(issue(
      "evidence_insufficient",
      "关键证据包含“证据不足”或“需要人工确认”，导出时必须保持保守文案。",
      "warning"
    ));
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings
  };
}
