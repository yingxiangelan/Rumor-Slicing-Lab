const requiredStringFields = [
  "rumor_claim",
  "verdict",
  "correct_statement",
  "plain_language_summary",
  "card_title",
  "card_body",
  "confidence_notes"
];

const requiredArrayFields = [
  "evidence_points",
  "refutation_logic",
  "persuasion_tactics",
  "risk_groups"
];

function issue(code, message, path = "") {
  return { code, message, path };
}

function isBlank(value) {
  return String(value ?? "").trim() === "";
}

function hasInsufficientEvidenceText(value) {
  return /证据不足|需要人工确认|待人工确认/.test(String(value ?? ""));
}

function validateSkippedResult(result, errors, warnings) {
  if (result.needs_human_review !== true) {
    errors.push(issue(
      "human_review_required",
      "skipped 结果必须设置 needs_human_review: true。",
      "needs_human_review"
    ));
  }

  if (isBlank(result.reason)) {
    errors.push(issue("missing_field", "skipped 结果必须说明跳过原因。", "reason"));
  }

  warnings.push(issue(
    "sensitive_skipped",
    "模型返回 skipped，前端应展示跳过原因和人工复核状态。",
    "status"
  ));
}

function validateEvidencePoints(result, errors, warnings) {
  result.evidence_points.forEach((point, index) => {
    for (const field of ["claim", "source_excerpt", "support_level"]) {
      if (isBlank(point?.[field])) {
        errors.push(issue(
          "invalid_evidence_point",
          `evidence_points[${index}] 缺少 ${field}。`,
          `evidence_points.${index}.${field}`
        ));
      }
    }

    if (hasInsufficientEvidenceText(point?.source_excerpt) || point?.support_level === "weak") {
      warnings.push(issue(
        "evidence_needs_review",
        `evidence_points[${index}] 证据较弱或需要人工确认。`,
        `evidence_points.${index}`
      ));
    }
  });
}

export function validateSliceResult(result = {}, sourceCase = {}) {
  const errors = [];
  const warnings = [];

  if (isBlank(result.status)) {
    errors.push(issue("missing_field", "缺少 status。", "status"));
  }

  if (result.status === "skipped") {
    validateSkippedResult(result, errors, warnings);
    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  for (const field of requiredStringFields) {
    if (isBlank(result[field])) {
      errors.push(issue("missing_field", `缺少 ${field}。`, field));
    }
  }

  for (const field of requiredArrayFields) {
    if (!Array.isArray(result[field])) {
      errors.push(issue("invalid_type", `${field} 必须是数组。`, field));
    }
  }

  if (typeof result.needs_human_review !== "boolean") {
    errors.push(issue(
      "missing_field",
      "needs_human_review 必须存在且为布尔值。",
      "needs_human_review"
    ));
  }

  if (sourceCase.needs_human_review === true && result.needs_human_review !== true) {
    errors.push(issue(
      "human_review_required",
      "来源案例仍需人工复核，模型输出不能绕过 needs_human_review。",
      "needs_human_review"
    ));
  }

  if (Array.isArray(result.evidence_points)) {
    validateEvidencePoints(result, errors, warnings);
  }

  if (result.needs_human_review === true) {
    warnings.push(issue(
      "needs_human_review",
      "该切片结果仍需人工复核。",
      "needs_human_review"
    ));
  }

  if (["需核实", "缺乏证据"].includes(result.verdict)) {
    warnings.push(issue(
      "verdict_needs_review",
      "结论字段显示证据不足或需核实，应保留人工确认提示。",
      "verdict"
    ));
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}
