import { getExportableAuditCardClaims, createAuditCardDraft } from "../core/audit-card-draft.js";
import { escapeHtml } from "../core/html.js";

function pickDemoCase(cases = [], store) {
  return cases.find((item) => store.getArticleAudit?.(item.id)?.ok)
    ?? cases.find((item) => item.source_status === "verified")
    ?? cases[0]
    ?? null;
}

function hasClaimReview(reviews = {}) {
  return Object.values(reviews).some((review) => review?.status && review.status !== "pending");
}

const STEPS = [
  {
    title: "选择案例",
    desc: "从已整理的权威来源材料开始，不从任意网传内容直接判真假。",
    boundary: "案例状态区分 mock / pending_review / verified",
    action: "浏览案例库",
    hrefFn: () => "#/"
  },
  {
    title: "查看来源",
    desc: "确认来源 URL、发布机构、发布时间和材料粒度。",
    boundary: "AI 只基于当前保存材料做结构化转译",
    action: "查看来源",
    hrefFn: (id) => `#/case/${id}`
  },
  {
    title: "文章审查",
    desc: "把文章拆成多个可核查主张，逐条看证据状态。",
    boundary: "文章审查不是 AI 独立判断整篇真假",
    action: "打开审查",
    hrefFn: (id) => `#/audit/${id}`
  },
  {
    title: "主张复核",
    desc: "人工确认每条 claim 的证据、措辞和复核状态。",
    boundary: "未 approved 的 claim 不能作为可发布内容",
    action: "进入复核",
    hrefFn: (id) => `#/audit/${id}`
  },
  {
    title: "多点卡片",
    desc: "只把 approved + evidence-backed claim 转成信息设计卡片。",
    boundary: "PNG 导出必须保留来源和复核状态",
    action: "生成卡片",
    hrefFn: (id) => `#/audit-card/${id}`
  },
  {
    title: "AI 链路",
    desc: "查看 input、prompt、raw output、schema validation 和 run log。",
    boundary: "validation 通过不代表可发布，仍需人工复核",
    action: "查看链路",
    hrefFn: () => "#/runs"
  }
];

function renderStep(index, step, caseId, isPrimary) {
  const href = step.hrefFn(caseId);
  return `
    <li class="wf-step">
      <div class="wf-step-number">${index}</div>
      <div class="wf-step-body">
        <strong class="wf-step-title">${escapeHtml(step.title)}</strong>
        <p class="wf-step-desc">${escapeHtml(step.desc)}</p>
        <p class="wf-step-boundary">${escapeHtml(step.boundary)}</p>
        <a class="button ${isPrimary ? "primary" : ""}" href="${escapeHtml(href)}">${escapeHtml(step.action)}</a>
      </div>
    </li>
  `;
}

export function renderDemoFlow(cases = [], store) {
  const item = pickDemoCase(cases, store);
  if (!item) return "";

  const auditPayload = store.getArticleAudit?.(item.id);
  const reviews = store.getArticleAuditReviews?.(item.id) ?? {};
  const draft = auditPayload?.ok ? createAuditCardDraft(item, auditPayload, reviews) : null;
  const exportableCount = draft ? getExportableAuditCardClaims(draft).length : 0;
  const hasAudit = Boolean(auditPayload?.ok);
  const reviewed = hasClaimReview(reviews);

  return `
    <section class="panel wf-panel" data-view="demo-flow">
      <div class="wf-header">
        <div>
          <p class="eyebrow">答辩演示路线</p>
          <h2 class="wf-heading">推荐演示流程</h2>
        </div>
      </div>
      <p class="notice warning">AI 不是独立真假裁判。按以下链路展示：选择案例 → 查看来源 → 文章审查 → 主张复核 → 多点卡片 → AI 链路。所有结论需要来源证据和人工复核。</p>
      <div class="wf-case-bar">
        <span class="wf-case-label">当前推荐案例</span>
        <strong>${escapeHtml(item.title)}</strong>
        <span class="wf-case-meta">${escapeHtml(item.source_name)} · ${escapeHtml(item.published_at)} · needs_human_review: ${escapeHtml(String(item.needs_human_review !== false))}</span>
        <div class="tag-row">
          <span class="tag ${hasAudit ? "" : "amber"}">${hasAudit ? "已有文章审查" : "尚未生成文章审查"}</span>
          <span class="tag ${reviewed ? "" : "amber"}">${reviewed ? "已有主张复核" : "尚未完成主张复核"}</span>
          <span class="tag ${exportableCount ? "" : "coral"}">${exportableCount ? `可导出 approved claim: ${exportableCount}` : "尚无 approved claim"}</span>
        </div>
      </div>
      <ol class="wf-steps">
        ${STEPS.map((step, i) => renderStep(i + 1, step, item.id, i === 0)).join("")}
      </ol>
    </section>
  `;
}
