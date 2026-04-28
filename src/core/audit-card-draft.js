import { normalizeArticleClaimReview } from "./article-claim-review.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function clean(value) {
  return String(value ?? "").trim();
}

function getAudit(payload = {}) {
  return payload.result ?? payload.article_audit ?? payload;
}

function reviewStatus(claimId, reviews = {}) {
  return reviews[claimId]?.status ?? "pending";
}

export function isExportableAuditClaim(claim = {}) {
  const status = claim.evidenceStatus ?? claim.evidence_status ?? "";
  const currentReviewStatus = claim.reviewStatus ?? claim.review_status ?? "";
  const evidencePoints = claim.evidencePoints ?? claim.evidence_points ?? [];
  const matchedEvidenceReview = claim.matchedEvidenceReview ?? claim.matched_evidence_review ?? {};
  const matchedEvidenceReviewStatus = matchedEvidenceReview.status ?? "";

  return currentReviewStatus === "approved"
    && status !== "insufficient"
    && status !== "out_of_scope"
    && status !== ""
    && matchedEvidenceReviewStatus !== "rejected"
    && matchedEvidenceReviewStatus !== "needs_more_evidence"
    && Array.isArray(evidencePoints)
    && evidencePoints.length > 0;
}

function safeConclusionForClaim(claim, review = {}) {
  const status = claim.evidence_status ?? "insufficient";
  const readableClaim = claim.normalized_claim ?? claim.original_quote ?? "";

  if (status === "insufficient" || status === "out_of_scope") {
    return `当前证据不足：${readableClaim}`;
  }
  if (review.status === "rejected") {
    return `已拒绝使用：${readableClaim}`;
  }
  return claim.reasoning || claim.normalized_claim || claim.original_quote || "该主张需要人工复核。";
}

export function createAuditCardDraft(caseItem = {}, auditPayload = {}, claimReviews = {}, savedDraft = {}) {
  const audit = getAudit(auditPayload);
  const claims = asArray(audit.article_claims).map((claim, index) => {
    const review = normalizeArticleClaimReview(claimReviews[claim.id] ?? {});
    return {
      id: claim.id ?? `claim_${index + 1}`,
      originalQuote: clean(claim.original_quote),
      normalizedClaim: clean(claim.normalized_claim),
      claimType: claim.claim_type ?? "other",
      evidenceStatus: claim.evidence_status ?? "insufficient",
      issueTypes: asArray(claim.issue_types),
      evidencePoints: asArray(claim.evidence_points),
      reasoning: clean(claim.reasoning),
      confidenceNotes: clean(claim.confidence_notes),
      needsHumanReview: claim.needs_human_review !== false,
      reviewStatus: review.status,
      matchedEvidenceReview: review.matchedEvidenceReview,
      safeConclusion: safeConclusionForClaim(claim, review)
    };
  });

  const defaultSelected = claims
    .filter((claim) => isExportableAuditClaim(claim))
    .slice(0, 4)
    .map((claim) => claim.id);

  const savedSelected = asArray(savedDraft.selectedClaimIds)
    .filter((id) => claims.some((claim) => claim.id === id && claim.reviewStatus !== "rejected"));

  return {
    caseId: caseItem.id ?? "",
    templateId: savedDraft.templateId || "claim_matrix",
    title: savedDraft.title || `${caseItem.title ?? "文章"}：多主张证据审查`,
    body: savedDraft.body || "这张卡片基于文章级多主张审查生成。证据不足或未通过复核的主张不能写成最终反驳结论。",
    selectedClaimIds: savedSelected.length ? savedSelected : defaultSelected,
    claims,
    overallAssessment: audit.overall_assessment ?? {},
    sourceName: caseItem.source_name ?? "",
    sourceUrl: caseItem.source_url ?? "",
    sourceStatus: caseItem.source_status ?? "pending_review",
    needsHumanReview: true
  };
}

export function getSelectedAuditCardClaims(draft = {}) {
  const selected = new Set(asArray(draft.selectedClaimIds));
  return asArray(draft.claims).filter((claim) => selected.has(claim.id) && claim.reviewStatus !== "rejected");
}

export function getExportableAuditCardClaims(draft = {}) {
  const selected = new Set(asArray(draft.selectedClaimIds));
  return asArray(draft.claims).filter((claim) => selected.has(claim.id) && isExportableAuditClaim(claim));
}

export function validateAuditCardExport(draft = {}) {
  const errors = [];
  const selectedClaims = getSelectedAuditCardClaims(draft);
  const exportableClaims = getExportableAuditCardClaims(draft);

  if (!clean(draft.sourceName) || !clean(draft.sourceUrl)) {
    errors.push({
      code: "missing_source",
      message: "导出 PNG 必须保留来源名称和来源 URL。"
    });
  }

  if (!asArray(draft.selectedClaimIds).length || !selectedClaims.length) {
    errors.push({
      code: "no_selected_claim",
      message: "请先选择至少 1 条主张用于卡片预览。"
    });
  }

  if (!exportableClaims.length) {
    errors.push({
      code: "no_approved_claim",
      message: "至少需要 1 条已通过人工复核且有证据支撑的主张，才能导出 PNG。需要先在文章审查页完成主张级人工复核。"
    });
  }

  const warnings = selectedClaims
    .filter((claim) => !isExportableAuditClaim(claim))
    .map((claim) => ({
      code: "non_exportable_claim_selected",
      message: `${claim.id || "claim"} 可继续预览，但 pending / needs_revision / rejected / insufficient / out_of_scope 主张不能导出为最终 PNG 主内容。`
    }));

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

export function getAuditCardExportDraft(draft = {}) {
  const selectedClaims = getExportableAuditCardClaims(draft);
  const evidenceText = selectedClaims
    .map((claim, index) => `${index + 1}. ${claim.safeConclusion}`)
    .join("\n") || "当前没有可用于卡片主内容的主张，需要人工复核。";

  return {
    auditCardMode: true,
    exportableClaimCount: selectedClaims.length,
    auditCardClaims: selectedClaims.map((claim) => ({
      id: claim.id,
      normalizedClaim: claim.normalizedClaim,
      evidenceStatus: claim.evidenceStatus,
      reviewStatus: claim.reviewStatus,
      safeConclusion: claim.safeConclusion,
      evidencePoints: claim.evidencePoints
    })),
    caseId: draft.caseId,
    templateId: "evidence_stack",
    title: draft.title,
    body: draft.body,
    evidenceText,
    evidenceIndex: 0,
    evidenceOptions: selectedClaims.map((claim) => ({
      claim: claim.normalizedClaim,
      source_excerpt: claim.safeConclusion,
      support_level: claim.evidenceStatus
    })),
    sourceName: draft.sourceName,
    sourceUrl: draft.sourceUrl,
    sourceStatus: draft.sourceStatus,
    needsHumanReview: draft.needsHumanReview !== false,
    rumorClaim: "原文中的多个待核查主张",
    correctStatement: "请按主张级证据矩阵逐条核对来源、证据和人工复核状态。",
    refutationLogic: selectedClaims.map((claim, index) => ({
      step: index + 1,
      logic: claim.safeConclusion,
      based_on: claim.evidencePoints[0]?.source_excerpt || claim.confidenceNotes || "需要人工确认"
    }))
  };
}
