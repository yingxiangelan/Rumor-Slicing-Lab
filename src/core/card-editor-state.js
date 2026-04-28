import { getCardTemplate } from "./card-templates.js";

const FALLBACK_TITLE = "这条说法需要先核对来源";
const FALLBACK_BODY = "该卡片基于来源材料的结构化转译生成，发布前需要人工复核。";
const FALLBACK_EVIDENCE = "证据不足，需要人工确认。";

function clean(value) {
  return String(value ?? "").trim();
}

function normalizeEvidenceOptions(caseItem) {
  const points = Array.isArray(caseItem.evidence_points) ? caseItem.evidence_points : [];
  if (!points.length) {
    return [
      {
        claim: "证据不足",
        source_excerpt: FALLBACK_EVIDENCE,
        source_location: "人工复核",
        support_level: "weak"
      }
    ];
  }
  return points;
}

function clampEvidenceIndex(value, evidenceOptions) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(Math.max(parsed, 0), evidenceOptions.length - 1);
}

function normalizeRefutationLogic(caseItem) {
  const steps = Array.isArray(caseItem.refutation_logic) ? caseItem.refutation_logic : [];
  if (steps.length) return steps;
  return [
    {
      step: 1,
      logic: "证据不足，需要人工确认后再生成反驳逻辑。",
      based_on: "人工复核"
    }
  ];
}

export function createCardDraft(caseItem, options = {}) {
  options = options ?? {};
  const evidenceOptions = normalizeEvidenceOptions(caseItem);
  const evidenceIndex = clampEvidenceIndex(options.evidenceIndex ?? 0, evidenceOptions);
  const selectedEvidence = evidenceOptions[evidenceIndex];

  return {
    caseId: caseItem.id,
    templateId: getCardTemplate(options.templateId ?? "myth_fact").id,
    title: clean(options.title ?? caseItem.card_title) || FALLBACK_TITLE,
    body: clean(options.body ?? caseItem.card_body) || FALLBACK_BODY,
    evidenceIndex,
    evidenceText: clean(options.evidenceText ?? selectedEvidence.source_excerpt) || FALLBACK_EVIDENCE,
    evidenceOptions,
    sourceName: clean(caseItem.source_name) || "来源待确认",
    sourceUrl: clean(caseItem.source_url) || "来源 URL 待确认",
    sourceStatus: clean(caseItem.source_status) || "pending_review",
    needsHumanReview: Boolean(caseItem.needs_human_review),
    rumorClaim: clean(caseItem.rumor_claim) || "原始说法需要人工确认。",
    correctStatement: clean(caseItem.correct_statement) || "正确说法需要人工根据来源材料确认。",
    refutationLogic: normalizeRefutationLogic(caseItem)
  };
}

export function mergeCardDraft(caseItem, savedDraft = {}) {
  return createCardDraft(caseItem, savedDraft);
}

export function updateCardDraft(draft, patch = {}) {
  const evidenceOptions = Array.isArray(draft.evidenceOptions) && draft.evidenceOptions.length
    ? draft.evidenceOptions
    : normalizeEvidenceOptions({});
  const evidenceIndex = patch.evidenceIndex === undefined
    ? draft.evidenceIndex
    : clampEvidenceIndex(patch.evidenceIndex, evidenceOptions);
  const selectedEvidence = evidenceOptions[evidenceIndex];
  const evidenceText = patch.evidenceText === undefined
    ? (patch.evidenceIndex === undefined ? draft.evidenceText : selectedEvidence.source_excerpt)
    : clean(patch.evidenceText);

  return {
    ...draft,
    templateId: getCardTemplate(patch.templateId ?? draft.templateId).id,
    title: clean(patch.title ?? draft.title) || FALLBACK_TITLE,
    body: clean(patch.body ?? draft.body) || FALLBACK_BODY,
    evidenceIndex,
    evidenceText: evidenceText || FALLBACK_EVIDENCE,
    evidenceOptions,
    sourceName: draft.sourceName,
    sourceUrl: draft.sourceUrl,
    sourceStatus: draft.sourceStatus,
    needsHumanReview: draft.needsHumanReview
  };
}
