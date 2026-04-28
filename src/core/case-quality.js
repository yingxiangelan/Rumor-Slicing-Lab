function isNonEmpty(value) {
  return String(value ?? "").trim().length > 0;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function hasEvidencePoints(caseItem = {}) {
  return asArray(caseItem.evidence_points).some((point) =>
    isNonEmpty(point?.source_excerpt) && isNonEmpty(point?.support_level)
  );
}

function normalizeMaterialType(value, sourceStatus) {
  const type = String(value ?? "").trim();
  if (["full_text", "excerpt", "summary", "demo"].includes(type)) return type;
  return sourceStatus === "demo" ? "demo" : "summary";
}

function getArticleClaims(articleAuditPayload = null) {
  return asArray(articleAuditPayload?.result?.article_claims ?? articleAuditPayload?.article_claims);
}

function claimReviewStatus(claimId, claimReviews = {}) {
  return claimReviews?.[claimId]?.status ?? "pending";
}

function isSupportedClaim(claim = {}) {
  const status = claim.evidence_status ?? claim.evidenceStatus;
  return !["insufficient", "out_of_scope"].includes(status) &&
    asArray(claim.evidence_points ?? claim.evidencePoints).length > 0;
}

export function evaluateCaseQuality(caseItem = {}, context = {}) {
  const sourceMaterialType = normalizeMaterialType(caseItem.source_material_type, caseItem.source_status);
  const hasSourceMaterial = isNonEmpty(caseItem.raw_text) &&
    isNonEmpty(caseItem.source_material_note) &&
    isNonEmpty(caseItem.source_title);
  const sourceMaterialIsFullText = sourceMaterialType === "full_text";
  const sourceMaterialNeedsManualCheck = ["summary", "excerpt"].includes(sourceMaterialType) ||
    caseItem.source_status !== "verified";
  const sourceFields = {
    title: isNonEmpty(caseItem.title),
    source_title: isNonEmpty(caseItem.source_title),
    source_name: isNonEmpty(caseItem.source_name),
    source_url: isNonEmpty(caseItem.source_url) && !String(caseItem.source_url).startsWith("mock:"),
    published_at: isNonEmpty(caseItem.published_at),
    raw_text: hasSourceMaterial
  };
  const missingSourceFields = Object.entries(sourceFields)
    .filter(([, ok]) => !ok)
    .map(([key]) => key);
  const articleClaims = getArticleClaims(context.articleAudit);
  const hasApprovedClaim = articleClaims.some((claim) => claimReviewStatus(claim.id, context.claimReviews) === "approved");
  const hasExportableCard = articleClaims.some((claim) =>
    claimReviewStatus(claim.id, context.claimReviews) === "approved" && isSupportedClaim(claim)
  );
  const hasSliceRun = Boolean(context.sliceRun?.ok);
  const hasArticleAudit = Boolean(context.articleAudit?.ok);
  const hasCardDraft = Boolean(context.cardDraft);
  const hasTraceableEvidence = hasEvidencePoints(caseItem);
  const blockers = [];
  const warnings = [];

  if (!sourceFields.title) blockers.push("缺标题");
  if (!sourceFields.source_title) blockers.push("缺原文标题 source_title");
  if (!sourceFields.source_name) blockers.push("缺来源名称");
  if (!sourceFields.source_url) blockers.push("缺来源 URL");
  if (!sourceFields.published_at) blockers.push("缺发布时间");
  if (!hasSourceMaterial) blockers.push("缺来源材料说明或正文摘要");
  if (sourceMaterialType === "summary") warnings.push("当前为来源摘要，答辩前建议人工核对原文，不能显示为完整原文。");
  if (sourceMaterialType === "excerpt") warnings.push("当前为原文节选，未覆盖原文全部内容。");
  if (sourceMaterialType === "demo") warnings.push("当前为演示材料，不能当作权威来源。");
  if (!hasTraceableEvidence) blockers.push("缺可追溯证据片段");
  if (caseItem.needs_human_review) blockers.push("仍需人工复核");
  if (!hasArticleAudit) blockers.push("尚未生成文章审查");
  if (hasArticleAudit && !hasApprovedClaim) blockers.push("尚无已通过主张级复核的 claim");
  if (hasArticleAudit && hasApprovedClaim && !hasExportableCard) blockers.push("approved claim 缺少可导出证据");

  const demoReadinessScore = [
    Object.values(sourceFields).every(Boolean),
    hasTraceableEvidence,
    hasSliceRun,
    hasArticleAudit,
    hasApprovedClaim,
    hasExportableCard || hasCardDraft
  ].filter(Boolean).length;

  return {
    sourceCompleteness: {
      complete: missingSourceFields.length === 0,
      fields: sourceFields,
      missing: missingSourceFields
    },
    hasSourceMaterial,
    sourceMaterialType,
    sourceMaterialIsFullText,
    sourceMaterialNeedsManualCheck,
    hasTraceableEvidence,
    hasSliceRun,
    hasArticleAudit,
    hasApprovedClaim,
    hasExportableCard,
    hasCardDraft,
    demoReadinessScore,
    blockers,
    warnings
  };
}

export function summarizeCaseQuality(cases = [], qualityById = new Map()) {
  const qualities = cases.map((item) =>
    qualityById.get(item.id) ?? evaluateCaseQuality(item)
  );
  const exportableCardCases = qualities.filter((quality) => quality.hasExportableCard).length;
  return {
    totalCases: cases.length,
    verifiedCases: cases.filter((item) => item.source_status === "verified").length,
    pendingReviewCases: cases.filter((item) => item.source_status === "pending_review").length,
    demoCases: cases.filter((item) => item.source_status === "demo").length,
    sourceCompleteCases: qualities.filter((quality) => quality.sourceCompleteness.complete).length,
    traceableEvidenceCases: qualities.filter((quality) => quality.hasTraceableEvidence).length,
    auditedCases: qualities.filter((quality) => quality.hasArticleAudit).length,
    exportableCardCases,
    exportableCards: exportableCardCases,
    demoReadyCases: qualities.filter((quality) => quality.demoReadinessScore >= 6 && !quality.blockers.length).length
  };
}
