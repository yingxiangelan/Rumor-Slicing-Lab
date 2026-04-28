import {
  getMatchedEvidenceReviewStatusLabel,
  getMatchedEvidenceReviewStatusTone,
  normalizeArticleClaimReview
} from "./article-claim-review.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function compact(value = "", maxLength = 160) {
  const text = clean(value);
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

const claimReviewStatusLabels = {
  pending: "待复核",
  approved: "已通过",
  needs_revision: "需要修改",
  rejected: "已拒绝"
};

function parseMatchedTerms(claim = {}) {
  const text = `${claim.reasoning ?? ""} ${claim.confidence_notes ?? ""}`;
  const match = text.match(/matched terms:\s*([^;。]+)/i);
  if (!match) return [];
  return match[1]
    .split(/[,，、]/)
    .map(clean)
    .filter(Boolean)
    .slice(0, 5);
}

function hasVerifiedCandidateSignal(claim = {}) {
  const notes = `${claim.reasoning ?? ""} ${claim.confidence_notes ?? ""}`.toLowerCase();
  return notes.includes("matched verified case") ||
    notes.includes("verified evidence candidate") ||
    notes.includes("retrieval assistance");
}

function firstTraceableEvidencePoint(claim = {}) {
  return asArray(claim.evidence_points).find((point) => (
    clean(point?.source_name) &&
    clean(point?.source_url) &&
    clean(point?.source_excerpt)
  )) ?? null;
}

export function getEvidenceCandidateViewModel(claim = {}, claimReview = {}) {
  const review = normalizeArticleClaimReview(claimReview);
  const matchedEvidenceReview = review.matchedEvidenceReview;
  const candidateStatus = matchedEvidenceReview.status;
  const evidencePoint = firstTraceableEvidencePoint(claim);
  const hasCandidate = Boolean(evidencePoint && hasVerifiedCandidateSignal(claim));
  const sourceName = hasCandidate ? clean(evidencePoint.source_name) : "";
  const sourceUrl = hasCandidate ? clean(evidencePoint.source_url) : "";
  const sourceExcerpt = hasCandidate ? compact(evidencePoint.source_excerpt) : "";
  const matchedTerms = hasCandidate ? parseMatchedTerms(claim) : [];
  const candidateStatusLabel = getMatchedEvidenceReviewStatusLabel(candidateStatus);
  const reviewStatusLabel = claimReviewStatusLabels[review.status] ?? claimReviewStatusLabels.pending;

  return {
    hasCandidate,
    sourceName,
    sourceUrl,
    sourceExcerpt,
    matchedTerms,
    candidateStatus,
    candidateStatusLabel,
    candidateStatusTone: getMatchedEvidenceReviewStatusTone(candidateStatus),
    reviewStatus: review.status,
    reviewStatusLabel,
    isAccepted: candidateStatus === "accepted",
    isRejected: candidateStatus === "rejected",
    needsMoreEvidence: candidateStatus === "needs_more_evidence",
    humanReadableSummary: hasCandidate
      ? `本地权威证据候选来自 ${sourceName}。状态：${candidateStatusLabel}。这只是证据候选，不代表自动判断真假，仍需结合主张级人工复核。`
      : "未发现可展示的本地权威证据候选；用户导入文章不能当作权威来源，仍需人工复核。"
  };
}
