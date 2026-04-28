const mergeableFields = [
  "rumor_claim",
  "verdict",
  "evidence_points",
  "refutation_logic",
  "persuasion_tactics",
  "risk_groups",
  "correct_statement",
  "plain_language_summary",
  "card_title",
  "card_body",
  "card_style_tags",
  "visual_suggestions",
  "confidence_notes"
];

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function normalizeReview(review = {}) {
  const status = ["pending", "needs_revision", "rejected"].includes(review.status)
    ? review.status
    : "pending";

  return {
    ...review,
    status
  };
}

function withReviewBoundary(caseItem) {
  return {
    ...caseItem,
    source_status: "pending_review",
    needs_human_review: true,
    review: normalizeReview(caseItem.review)
  };
}

function appendConfidenceNote(current, note) {
  const base = String(current ?? "").trim();
  if (!base) return note;
  if (base.includes(note)) return base;
  return `${base} ${note}`;
}

export function mergeSliceResultIntoCase(caseItem, slicePayload) {
  const base = withReviewBoundary(caseItem);
  const validationValid = slicePayload?.validation?.valid === true;

  if (slicePayload?.ok !== true || !validationValid || !slicePayload.result) {
    return base;
  }

  const result = slicePayload.result;
  if (result.status === "skipped") {
    const reason = result.reason ? `原因：${result.reason}` : "未提供跳过原因。";
    return {
      ...base,
      confidence_notes: appendConfidenceNote(
        base.confidence_notes,
        `LLM 返回 skipped，未合并结构化字段，${reason} 该案例仍需人工校验。`
      )
    };
  }

  const mergedFields = {};
  for (const field of mergeableFields) {
    if (result[field] !== undefined) {
      mergedFields[field] = clone(result[field]);
    }
  }

  return {
    ...base,
    ...mergedFields,
    id: base.id,
    source_url: base.source_url,
    source_name: base.source_name,
    published_at: base.published_at,
    raw_text: base.raw_text,
    images: base.images,
    source_status: "pending_review",
    needs_human_review: true,
    review: base.review,
    confidence_notes: appendConfidenceNote(
      mergedFields.confidence_notes ?? base.confidence_notes,
      "该结构化结果由 LLM 生成，需人工校验。"
    )
  };
}
