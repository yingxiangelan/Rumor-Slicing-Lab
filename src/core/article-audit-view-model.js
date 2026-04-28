import { isExportableAuditClaim } from "./audit-card-draft.js";
import { normalizeArticleClaimReview } from "./article-claim-review.js";
import { getEvidenceCandidateViewModel } from "./evidence-candidate-view-model.js";

const evidenceStatuses = ["supported", "contradicted", "misleading", "insufficient", "out_of_scope"];
const reviewStatuses = ["pending", "approved", "needs_revision", "rejected"];

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function countBy(values, allowedValues) {
  const counts = Object.fromEntries(allowedValues.map((value) => [value, 0]));
  for (const value of values) {
    if (Object.hasOwn(counts, value)) counts[value] += 1;
  }
  return counts;
}

function normalizeFilterValue(value) {
  return value && value !== "all" ? value : "all";
}

export function getArticleAuditClaims(audit = {}) {
  return asArray(audit.article_claims);
}

export function summarizeArticleAudit(audit = {}, claimReviews = {}) {
  const claims = getArticleAuditClaims(audit);
  const assessment = audit.overall_assessment ?? {};
  const reviewValues = claims.map((claim) => claimReviews[claim.id]?.status ?? "pending");

  return {
    totalClaims: claims.length,
    evidenceStatusCounts: countBy(claims.map((claim) => claim.evidence_status), evidenceStatuses),
    reviewStatusCounts: countBy(reviewValues, reviewStatuses),
    riskLevel: assessment.risk_level ?? "unknown",
    mainIssueTypes: asArray(assessment.main_issue_types),
    needsHumanReviewCount: claims.filter((claim) => claim.needs_human_review !== false).length
  };
}

export function getArticleAuditReadiness(audit = null, claimReviews = {}) {
  const claims = getArticleAuditClaims(audit ?? {});
  const approvedClaims = claims.filter((claim) => normalizeArticleClaimReview(claimReviews[claim.id] ?? {}).status === "approved");
  const exportableClaims = approvedClaims.filter((claim) => isExportableAuditClaim({
    evidenceStatus: claim.evidence_status,
    reviewStatus: normalizeArticleClaimReview(claimReviews[claim.id] ?? {}).status,
    evidencePoints: claim.evidence_points,
    matchedEvidenceReview: normalizeArticleClaimReview(claimReviews[claim.id] ?? {}).matchedEvidenceReview
  }));
  const insufficientClaims = claims.filter((claim) => ["insufficient", "out_of_scope"].includes(claim.evidence_status));
  const approvedWithoutEvidence = approvedClaims.filter((claim) => !Array.isArray(claim.evidence_points) || !claim.evidence_points.length);
  const blockers = [];

  if (!audit || !claims.length) {
    blockers.push("尚未生成文章审查。");
  }
  if (claims.length && !approvedClaims.length) {
    blockers.push("尚无已通过人工复核的主张，请先完成主张级复核。");
  }
  if (approvedWithoutEvidence.length) {
    blockers.push("已有通过复核的主张缺少来源证据，不能导出最终 PNG。");
  }
  if (approvedClaims.length && !exportableClaims.length && !approvedWithoutEvidence.length) {
    blockers.push("已通过复核的主张仍包含证据不足、超出范围或候选证据未通过的状态，不能导出最终 PNG。");
  }

  return {
    hasAudit: Boolean(audit && claims.length),
    totalClaims: claims.length,
    approvedClaims: approvedClaims.length,
    exportableClaims: exportableClaims.length,
    insufficientClaims: insufficientClaims.length,
    readyForAuditCard: Boolean(exportableClaims.length && !blockers.length),
    blockers
  };
}

export function getArticleAuditFilterOptions(audit = {}) {
  const claims = getArticleAuditClaims(audit);
  return {
    evidenceStatuses: [...new Set(claims.map((claim) => claim.evidence_status).filter(Boolean))],
    claimTypes: [...new Set(claims.map((claim) => claim.claim_type).filter(Boolean))]
  };
}

export function filterArticleClaims(claims = [], filters = {}, claimReviews = {}) {
  const evidenceStatus = normalizeFilterValue(filters.evidenceStatus);
  const claimType = normalizeFilterValue(filters.claimType);
  const reviewRequired = normalizeFilterValue(filters.reviewRequired);

  return asArray(claims).filter((claim) => {
    if (evidenceStatus !== "all" && claim.evidence_status !== evidenceStatus) return false;
    if (claimType !== "all" && claim.claim_type !== claimType) return false;
    if (reviewRequired === "required" && claim.needs_human_review === false) return false;
    if (reviewRequired === "not_required" && claim.needs_human_review !== false) return false;
    if (reviewRequired === "approved" && claimReviews[claim.id]?.status !== "approved") return false;
    return true;
  });
}

function hasMatchedEvidenceCandidate(claim = {}) {
  const evidencePoints = asArray(claim.evidence_points);
  const notes = `${claim.reasoning ?? ""} ${claim.confidence_notes ?? ""}`.toLowerCase();
  return evidencePoints.length > 0 && (
    notes.includes("matched verified case") ||
    notes.includes("verified evidence candidate") ||
    notes.includes("retrieval assistance")
  );
}

export function getArticleAuditClaimSummaries(audit = {}, claimReviews = {}) {
  return getArticleAuditClaims(audit).map((claim) => {
    const review = normalizeArticleClaimReview(claimReviews[claim.id] ?? {});
    return {
      id: claim.id ?? "",
      originalQuote: claim.original_quote ?? "",
      normalizedClaim: claim.normalized_claim ?? "",
      claimType: claim.claim_type ?? "other",
      evidenceStatus: claim.evidence_status ?? "insufficient",
      evidencePoints: asArray(claim.evidence_points),
      hasMatchedEvidenceCandidate: hasMatchedEvidenceCandidate(claim),
      evidenceCandidate: getEvidenceCandidateViewModel(claim, review),
      matchedEvidenceReview: review.matchedEvidenceReview,
      reviewStatus: review.status,
      claimStillNeedsHumanReview: claim.needs_human_review !== false || review.status !== "approved"
    };
  });
}

export function getEvidenceStatusTone(status) {
  if (status === "supported") return "";
  if (status === "contradicted" || status === "misleading") return "coral";
  if (status === "insufficient" || status === "out_of_scope") return "amber";
  return "amber";
}
