const auditStatuses = new Set(["completed", "skipped", "failed"]);
const sufficiencyLevels = new Set(["sufficient", "partial", "insufficient"]);
const claimTypes = new Set([
  "fact",
  "causality",
  "health_advice",
  "data_citation",
  "authority_claim",
  "risk_warning",
  "other"
]);
const evidenceStatuses = new Set([
  "supported",
  "contradicted",
  "misleading",
  "insufficient",
  "out_of_scope"
]);
const supportLevels = new Set(["strong", "medium", "weak"]);
const riskLevels = new Set(["low", "medium", "high", "unknown"]);
const conclusionStatuses = new Set(["supported", "contradicted", "misleading"]);

function issue(code, message, path = "") {
  return { code, message, path };
}

function isBlank(value) {
  return String(value ?? "").trim() === "";
}

function validateStringField(object, field, errors, pathPrefix = "") {
  if (isBlank(object?.[field])) {
    errors.push(issue("missing_field", `${field} is required.`, `${pathPrefix}${field}`));
  }
}

function validateArrayField(object, field, errors, pathPrefix = "") {
  if (!Array.isArray(object?.[field])) {
    errors.push(issue("invalid_type", `${field} must be an array.`, `${pathPrefix}${field}`));
  }
}

function validateEvidencePoint(point, errors, claimIndex, pointIndex) {
  const pathPrefix = `article_claims.${claimIndex}.evidence_points.${pointIndex}.`;
  for (const field of ["source_name", "source_url", "source_excerpt", "support_level"]) {
    validateStringField(point, field, errors, pathPrefix);
  }

  if (!isBlank(point?.support_level) && !supportLevels.has(point.support_level)) {
    errors.push(issue(
      "invalid_enum",
      "support_level must be strong, medium, or weak.",
      `${pathPrefix}support_level`
    ));
  }
}

function validateClaim(claim, audit, errors, warnings, index) {
  const pathPrefix = `article_claims.${index}.`;
  for (const field of ["id", "original_quote", "normalized_claim", "location", "claim_type", "evidence_status", "reasoning", "confidence_notes"]) {
    validateStringField(claim, field, errors, pathPrefix);
  }

  validateArrayField(claim, "issue_types", errors, pathPrefix);
  validateArrayField(claim, "evidence_points", errors, pathPrefix);

  if (!isBlank(claim?.claim_type) && !claimTypes.has(claim.claim_type)) {
    errors.push(issue("invalid_enum", "claim_type is not supported.", `${pathPrefix}claim_type`));
  }

  if (!isBlank(claim?.evidence_status) && !evidenceStatuses.has(claim.evidence_status)) {
    errors.push(issue("invalid_enum", "evidence_status is not supported.", `${pathPrefix}evidence_status`));
  }

  if (claim?.needs_human_review !== true) {
    errors.push(issue(
      "human_review_required",
      "Every claim-level audit result must keep needs_human_review: true.",
      `${pathPrefix}needs_human_review`
    ));
  }

  const evidencePoints = Array.isArray(claim?.evidence_points) ? claim.evidence_points : [];
  evidencePoints.forEach((point, pointIndex) => validateEvidencePoint(point, errors, index, pointIndex));

  if (conclusionStatuses.has(claim?.evidence_status) && evidencePoints.length === 0) {
    errors.push(issue(
      "missing_claim_evidence",
      "supported, contradicted, or misleading claims must include traceable evidence_points.",
      `${pathPrefix}evidence_points`
    ));
  }

  if (audit?.evidence_sufficiency === "insufficient" && conclusionStatuses.has(claim?.evidence_status)) {
    errors.push(issue(
      "insufficient_evidence_overreach",
      "When article evidence_sufficiency is insufficient, claims cannot be marked supported, contradicted, or misleading.",
      `${pathPrefix}evidence_status`
    ));
  }

  if (claim?.evidence_status === "insufficient" || claim?.evidence_status === "out_of_scope") {
    warnings.push(issue(
      "claim_needs_more_evidence",
      "This claim cannot be resolved from the current source material and needs human review.",
      pathPrefix.slice(0, -1)
    ));
  }
}

function validateOverallAssessment(assessment = {}, errors) {
  if (!assessment || typeof assessment !== "object" || Array.isArray(assessment)) {
    errors.push(issue("invalid_type", "overall_assessment must be an object.", "overall_assessment"));
    return;
  }

  validateStringField(assessment, "risk_level", errors, "overall_assessment.");
  validateStringField(assessment, "summary", errors, "overall_assessment.");
  validateArrayField(assessment, "main_issue_types", errors, "overall_assessment.");
  validateArrayField(assessment, "cannot_determine", errors, "overall_assessment.");

  if (!isBlank(assessment.risk_level) && !riskLevels.has(assessment.risk_level)) {
    errors.push(issue(
      "invalid_enum",
      "risk_level must be low, medium, high, or unknown.",
      "overall_assessment.risk_level"
    ));
  }
}

export function validateArticleAuditResult(result = {}) {
  const errors = [];
  const warnings = [];

  if (!auditStatuses.has(result.status)) {
    errors.push(issue("invalid_enum", "status must be completed, skipped, or failed.", "status"));
  }

  if (result.needs_human_review !== true) {
    errors.push(issue(
      "human_review_required",
      "Article audit results are drafts and must keep needs_human_review: true.",
      "needs_human_review"
    ));
  }

  if (result.status === "skipped") {
    validateStringField(result, "article_id", errors);
    validateStringField(result, "audit_id", errors);
    validateStringField(result, "provider", errors);
    validateStringField(result, "model", errors);
    warnings.push(issue("audit_skipped", "Article audit was skipped and needs human review.", "status"));
    return { valid: errors.length === 0, errors, warnings };
  }

  for (const field of ["article_id", "audit_id", "provider", "model", "evidence_sufficiency"]) {
    validateStringField(result, field, errors);
  }

  if (!isBlank(result.evidence_sufficiency) && !sufficiencyLevels.has(result.evidence_sufficiency)) {
    errors.push(issue(
      "invalid_enum",
      "evidence_sufficiency must be sufficient, partial, or insufficient.",
      "evidence_sufficiency"
    ));
  }

  validateArrayField(result, "article_claims", errors);
  if (Array.isArray(result.article_claims)) {
    if (result.article_claims.length === 0 && result.status === "completed") {
      errors.push(issue("missing_claims", "completed article audits must include article_claims.", "article_claims"));
    }
    result.article_claims.forEach((claim, index) => validateClaim(claim, result, errors, warnings, index));
  }

  validateOverallAssessment(result.overall_assessment, errors);

  if (result.evidence_sufficiency === "insufficient") {
    warnings.push(issue(
      "article_evidence_insufficient",
      "The article-level evidence is insufficient; do not produce final conclusions or publishable cards.",
      "evidence_sufficiency"
    ));
  }

  if (result.evidence_sufficiency === "partial") {
    warnings.push(issue(
      "article_evidence_partial",
      "The article-level evidence is partial; results remain a claim-level draft for review.",
      "evidence_sufficiency"
    ));
  }

  if (result.needs_human_review === true) {
    warnings.push(issue(
      "needs_human_review",
      "Article audit output must be manually reviewed before use.",
      "needs_human_review"
    ));
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}
