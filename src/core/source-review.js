function clean(value) {
  return String(value ?? "").trim();
}

function hasHttpSourceUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function hasTraceableEvidence(caseItem = {}) {
  return Array.isArray(caseItem.evidence_points) &&
    caseItem.evidence_points.some((point) => clean(point?.source_excerpt));
}

function isUserOrOcrMaterial(caseItem = {}) {
  const text = [
    caseItem.source_name,
    caseItem.source_material_type,
    caseItem.source_material_note,
    caseItem.confidence_notes
  ].map(clean).join(" ");

  return caseItem.source_material_type === "demo" ||
    /用户导入|待审文章|OCR|截图|非权威来源/.test(text);
}

export function validateCaseCanBeVerified(caseItem = {}) {
  const errors = [];

  if (!clean(caseItem.source_url)) {
    errors.push("missing_source_url");
  } else if (!hasHttpSourceUrl(caseItem.source_url)) {
    errors.push("invalid_source_url");
  }
  if (!clean(caseItem.source_name)) errors.push("missing_source_name");
  if (!clean(caseItem.title)) errors.push("missing_title");
  if (!clean(caseItem.raw_text) && !clean(caseItem.plain_language_summary)) {
    errors.push("missing_source_material");
  }
  if (!hasTraceableEvidence(caseItem)) errors.push("missing_evidence_excerpt");
  if (caseItem.needs_human_review !== true) errors.push("missing_human_review_boundary");
  if (isUserOrOcrMaterial(caseItem)) errors.push("non_authoritative_user_material");

  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

export function markCaseSourceVerified(caseItem = {}, reviewPatch = {}) {
  const validation = validateCaseCanBeVerified(caseItem);
  const reviewer = clean(reviewPatch.reviewer);
  const errors = [...(validation.errors ?? [])];

  if (!reviewer) errors.push("missing_reviewer");
  if (errors.length) return { ok: false, errors };

  const reviewedAt = clean(reviewPatch.reviewed_at) || new Date().toISOString();
  const userNotes = clean(reviewPatch.notes);
  const boundaryNote = "来源审核通过；这只表示来源元数据和证据片段通过人工核验，不代表 AI 独立判断真假，也不代表 claim-level 自动通过。";
  const reviewNotes = [userNotes, boundaryNote].filter(Boolean).join(" ");
  const materialNote = clean(caseItem.source_material_note);

  return {
    ok: true,
    caseItem: {
      ...caseItem,
      source_status: "verified",
      needs_human_review: true,
      source_material_note: [
        materialNote,
        "来源已人工核验，仍需 claim-level 复核。"
      ].filter(Boolean).join(" "),
      review: {
        ...(caseItem.review ?? {}),
        status: "approved",
        reviewer,
        reviewed_at: reviewedAt,
        notes: reviewNotes
      }
    }
  };
}
