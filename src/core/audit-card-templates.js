import {
  getExportableAuditCardClaims,
  getSelectedAuditCardClaims,
  isExportableAuditClaim
} from "./audit-card-draft.js";
import { escapeHtml } from "./html.js";
import { getSourceStatusLabel } from "./source-status.js";

export const AUDIT_CARD_TEMPLATES = [
  {
    id: "claim_matrix",
    name: "主张矩阵",
    description: "多主张证据矩阵，适合展示文章中哪些主张已完成来源核对和人工复核。"
  },
  {
    id: "top_risks",
    name: "风险摘要",
    description: "只展示已通过人工复核且有证据支撑的重点主张，适合答辩中快速说明主要信息风险。"
  },
  {
    id: "evidence_checklist",
    name: "证据清单",
    description: "核对清单风格，强调看来源、看证据、看条件和看复核状态。"
  }
];

function claimTitle(claim = {}) {
  return claim.normalizedClaim || claim.originalQuote || "未命名主张";
}

function claimConclusion(claim = {}) {
  return claim.safeConclusion || claim.reasoning || claim.confidenceNotes || "该主张仍需人工复核。";
}

const EVIDENCE_PILL_LABELS = {
  supported: "有来源支撑", contradicted: "与来源矛盾", misleading: "表达可能误导",
  insufficient: "证据不足", out_of_scope: "超出范围", unknown: "未确认"
};
const REVIEW_PILL_LABELS = {
  pending: "待复核", approved: "已通过", needs_revision: "需修改", rejected: "已拒绝"
};
const CLAIM_TYPE_PILL_LABELS = {
  factual: "事实主张", causal: "因果判断", statistical: "统计引用",
  health_advice: "健康建议", exaggeration: "夸大表达", other: "其他"
};

function renderStatusPills(claim = {}) {
  return `
    <span class="audit-card-status-pill">证据：${escapeHtml(EVIDENCE_PILL_LABELS[claim.evidenceStatus] ?? claim.evidenceStatus ?? "未确认")}<span class="sr-only">evidence_status: ${escapeHtml(claim.evidenceStatus || "unknown")}</span></span>
    <span class="audit-card-status-pill">复核：${escapeHtml(REVIEW_PILL_LABELS[claim.reviewStatus] ?? claim.reviewStatus ?? "待复核")}<span class="sr-only">review: ${escapeHtml(claim.reviewStatus || "pending")}</span></span>
    <span class="audit-card-status-pill">类型：${escapeHtml(CLAIM_TYPE_PILL_LABELS[claim.claimType] ?? claim.claimType ?? "其他")}<span class="sr-only">type: ${escapeHtml(claim.claimType || "other")}</span></span>
  `;
}

function renderClaimRows(claims = [], options = {}) {
  const { limit = claims.length, pending = false } = options;
  return claims.slice(0, limit).map((claim, index) => `
    <li class="audit-card-claim-row ${pending ? "pending" : "exportable"}">
      <span class="evidence-number">${index + 1}</span>
      <div>
        <strong>${escapeHtml(claimTitle(claim))}</strong>
        <p>${escapeHtml(claimConclusion(claim))}</p>
        <p class="meta">${renderStatusPills(claim)}</p>
        ${pending ? `<p class="small warning-text">待复核提示：该主张可以预览，但不能导出为最终 PNG 主内容。</p>` : ""}
      </div>
    </li>
  `).join("");
}

function renderPendingReviewNotes(claims = []) {
  const pendingClaims = claims.filter((claim) => !isExportableAuditClaim(claim));
  if (!pendingClaims.length) return "";

  return `
    <section class="audit-card-pending-section">
      <h4>待复核提示</h4>
      <p class="small">pending / needs_revision / insufficient / out_of_scope 主张不能作为最终辟谣结论，只能作为待复核提示。</p>
      <ul class="audit-card-claim-list compact">
        ${renderClaimRows(pendingClaims, { limit: 3, pending: true })}
      </ul>
    </section>
  `;
}

function renderNoExportableNotice() {
  return `
    <p class="notice warning">尚无可导出主张，需要先完成主张级人工复核。证据不足或未复核主张不能生成最终反驳。</p>
  `;
}

function renderClaimMatrix(draft, exportableClaims, selectedClaims) {
  return `
    <section class="audit-card-main-section">
      <h3>证据矩阵 / 已通过人工复核主张</h3>
      ${exportableClaims.length
        ? `<ul class="audit-card-claim-list matrix">${renderClaimRows(exportableClaims)}</ul>`
        : renderNoExportableNotice()}
    </section>
    ${renderPendingReviewNotes(selectedClaims)}
  `;
}

function renderTopRisks(draft, exportableClaims, selectedClaims) {
  const sorted = [...exportableClaims].sort((a, b) => {
    const weight = { misleading: 4, contradicted: 3, supported: 2, partial: 1 };
    return (weight[b.evidenceStatus] ?? 0) - (weight[a.evidenceStatus] ?? 0);
  });

  return `
    <section class="audit-card-main-section">
      <h3>已通过人工复核主张</h3>
      <p class="card-body-text">以下内容只来自已通过人工复核且有证据支撑的主张，不把证据不足内容写成风险结论。</p>
      ${sorted.length
        ? `<ul class="audit-card-claim-list top-risks">${renderClaimRows(sorted, { limit: 3 })}</ul>`
        : renderNoExportableNotice()}
    </section>
    ${renderPendingReviewNotes(selectedClaims)}
  `;
}

function renderEvidenceChecklist(draft, exportableClaims, selectedClaims) {
  return `
    <section class="audit-card-main-section">
      <h3>证据核对清单</h3>
      <ul class="audit-card-checklist">
        <li><strong>看来源</strong><p>${escapeHtml(draft.sourceName)} / ${escapeHtml(draft.sourceUrl)}</p></li>
        <li><strong>看证据</strong><p>进入主内容的每条主张都必须有 evidence_points；证据不足时必须标注“当前证据不足”。</p></li>
        <li><strong>看条件</strong><p>注意文章中的前提、适用范围和限定条件，避免把片段解释成普遍结论。</p></li>
        <li><strong>看复核状态</strong><p>approved 只表示该主张的结构化审查通过人工复核，不代表 AI 独立判断真假。</p></li>
      </ul>
      ${exportableClaims.length
        ? `<ul class="audit-card-claim-list checklist-claims">${renderClaimRows(exportableClaims, { limit: 3 })}</ul>`
        : renderNoExportableNotice()}
    </section>
    ${renderPendingReviewNotes(selectedClaims)}
  `;
}

export function getAuditCardTemplate(templateId) {
  return AUDIT_CARD_TEMPLATES.find((template) => template.id === templateId) ?? AUDIT_CARD_TEMPLATES[0];
}

export function renderAuditCardTemplate(draft = {}) {
  const template = getAuditCardTemplate(draft.templateId);
  const selectedClaims = getSelectedAuditCardClaims(draft);
  const exportableClaims = getExportableAuditCardClaims(draft);
  const body = template.id === "top_risks"
    ? renderTopRisks(draft, exportableClaims, selectedClaims)
    : template.id === "evidence_checklist"
      ? renderEvidenceChecklist(draft, exportableClaims, selectedClaims)
      : renderClaimMatrix(draft, exportableClaims, selectedClaims);

  return `
    <article class="rumor-card audit-card-preview" data-template="${escapeHtml(template.id)}">
      <div class="card-kicker">文章级多主张证据审查</div>
      <h2>${escapeHtml(draft.title)}</h2>
      <p class="card-body-text">${escapeHtml(draft.body)}</p>
      ${body}
      <section class="source-strip">
        <p>来源提示：${escapeHtml(draft.sourceName)} / ${escapeHtml(draft.sourceUrl)} / ${escapeHtml(getSourceStatusLabel(draft.sourceStatus))}</p>
        <p>人工复核：${draft.needsHumanReview !== false ? "需要" : "不需要"}<span class="sr-only">needs_human_review: ${escapeHtml(String(draft.needsHumanReview !== false))}</span></p>
        <p>本卡片不是 AI 独立判断真假；证据不足主张不能生成最终反驳。</p>
      </section>
    </article>
  `;
}
