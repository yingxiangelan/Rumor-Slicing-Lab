const statusLabels = {
  pending: "待校验",
  approved: "人工校验通过",
  needs_revision: "需要修改",
  rejected: "拒绝展示"
};

const checkLabels = {
  unchecked: "未检查",
  pass: "通过",
  fail: "未通过"
};

const validStatuses = new Set(Object.keys(statusLabels));
const validChecks = new Set(Object.keys(checkLabels));

function clean(value) {
  return String(value ?? "").trim();
}

function normalizeStatus(value) {
  return validStatuses.has(value) ? value : "pending";
}

function normalizeCheck(value) {
  return validChecks.has(value) ? value : "unchecked";
}

export function normalizeReview(review = {}) {
  return {
    status: normalizeStatus(review.status),
    reviewer: clean(review.reviewer),
    reviewed_at: clean(review.reviewed_at),
    notes: clean(review.notes),
    field_accuracy: normalizeCheck(review.field_accuracy),
    evidence_traceability: normalizeCheck(review.evidence_traceability),
    logic_clarity: normalizeCheck(review.logic_clarity),
    card_safety: normalizeCheck(review.card_safety)
  };
}

export function applyReviewUpdate(caseItem, reviewPatch = {}, options = {}) {
  const nextReview = normalizeReview({
    ...normalizeReview(caseItem.review),
    ...reviewPatch,
    reviewer: clean(reviewPatch.reviewer) || options.reviewer || "local-reviewer",
    reviewed_at: options.reviewed_at || new Date().toISOString()
  });

  return {
    ...caseItem,
    needs_human_review: nextReview.status !== "approved",
    review: nextReview
  };
}

export function getReviewStatusLabel(status) {
  return statusLabels[status] ?? statusLabels.pending;
}

export function getReviewCheckLabel(value) {
  return checkLabels[value] ?? checkLabels.unchecked;
}

export function isReviewApproved(review) {
  return normalizeReview(review).status === "approved";
}
