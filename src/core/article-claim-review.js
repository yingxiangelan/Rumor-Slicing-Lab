const allowedStatuses = new Set(["pending", "approved", "needs_revision", "rejected"]);
const allowedCheckValues = new Set(["pass", "weak", "fail"]);
const allowedMatchedEvidenceReviewStatuses = new Set(["pending", "accepted", "rejected", "needs_more_evidence"]);

function normalizeStatus(value) {
  return allowedStatuses.has(value) ? value : "pending";
}

function normalizeCheck(value) {
  return allowedCheckValues.has(value) ? value : "weak";
}

function normalizeMatchedEvidenceReviewStatus(value) {
  return allowedMatchedEvidenceReviewStatuses.has(value) ? value : "pending";
}

export function normalizeMatchedEvidenceReview(review = {}) {
  return {
    status: normalizeMatchedEvidenceReviewStatus(review.status),
    reviewed_at: typeof review.reviewed_at === "string" ? review.reviewed_at : "",
    notes: typeof review.notes === "string" ? review.notes : ""
  };
}

export function normalizeArticleClaimReview(review = {}) {
  const matchedEvidenceReview = review.matchedEvidenceReview ?? review.matched_evidence_review ?? {};

  return {
    status: normalizeStatus(review.status),
    evidence_check: normalizeCheck(review.evidence_check),
    wording_check: normalizeCheck(review.wording_check),
    notes: typeof review.notes === "string" ? review.notes : "",
    reviewed_at: typeof review.reviewed_at === "string" ? review.reviewed_at : "",
    matchedEvidenceReview: normalizeMatchedEvidenceReview(matchedEvidenceReview)
  };
}

export function applyArticleClaimReviewUpdate(currentReviews = {}, claimId, reviewPatch = {}, options = {}) {
  if (!claimId) return { ...currentReviews };
  const now = options.now ?? new Date().toISOString();
  const current = normalizeArticleClaimReview(currentReviews[claimId] ?? {});
  const hasMatchedEvidencePatch = Object.hasOwn(reviewPatch, "matchedEvidenceReview");
  const matchedEvidenceReview = normalizeMatchedEvidenceReview({
    ...current.matchedEvidenceReview,
    ...(hasMatchedEvidencePatch ? reviewPatch.matchedEvidenceReview : {}),
    reviewed_at: hasMatchedEvidencePatch ? now : current.matchedEvidenceReview.reviewed_at
  });

  return {
    ...currentReviews,
    [claimId]: normalizeArticleClaimReview({
      ...current,
      ...reviewPatch,
      matchedEvidenceReview,
      reviewed_at: now
    })
  };
}

export function getArticleClaimReviewStatusLabel(status) {
  return {
    pending: "待复核",
    approved: "已通过",
    needs_revision: "需要修改",
    rejected: "拒绝使用"
  }[normalizeStatus(status)];
}

export function getArticleClaimReviewCheckLabel(value) {
  return {
    pass: "通过",
    weak: "存疑",
    fail: "不通过"
  }[normalizeCheck(value)];
}

export function getMatchedEvidenceReviewStatusLabel(status) {
  return {
    pending: "待确认",
    accepted: "已确认可参考",
    rejected: "已拒绝",
    needs_more_evidence: "需要补充证据"
  }[normalizeMatchedEvidenceReviewStatus(status)] ?? "待确认";
}

export function getMatchedEvidenceReviewStatusTone(status) {
  return {
    pending: "amber",
    accepted: "green",
    rejected: "coral",
    needs_more_evidence: "amber"
  }[normalizeMatchedEvidenceReviewStatus(status)] ?? "amber";
}
