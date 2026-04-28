import { badge } from "../components/badge.js";
import { renderLayout } from "../components/layout.js";
import { postJson } from "../core/api-client.js";
import {
  filterArticleClaims,
  getArticleAuditReadiness,
  getArticleAuditClaims,
  getArticleAuditClaimSummaries,
  getArticleAuditFilterOptions,
  getEvidenceStatusTone,
  summarizeArticleAudit
} from "../core/article-audit-view-model.js";
import {
  getArticleClaimReviewCheckLabel,
  getArticleClaimReviewStatusLabel,
  normalizeArticleClaimReview
} from "../core/article-claim-review.js";
import { escapeHtml } from "../core/html.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function renderValidationIssues(title, issues = [], tone = "coral") {
  if (!issues.length) return "";

  return `
    <section class="panel compact-panel">
      <h3>${escapeHtml(title)}</h3>
      <ul class="check-list">
        ${issues.map((issue) => `
          <li>
            ${badge(issue.code ?? "issue", tone)}
            <p>${escapeHtml(issue.message ?? "")}</p>
            ${issue.path ? `<p class="meta">${escapeHtml(issue.path)}</p>` : ""}
          </li>
        `).join("")}
      </ul>
    </section>
  `;
}

function renderAuditToolbar(item, hasPayload) {
  const actionButton = hasPayload
    ? `<button id="regenerate-article-audit" class="button primary" type="button">重新生成文章审查</button>`
    : `<button id="generate-article-audit" class="button primary" type="button">生成文章审查</button>`;
  return `${actionButton}<a class="button" href="#/audit-card/${escapeHtml(item.id)}">多点辟谣卡</a><details class="audit-more-actions"><summary class="button">更多操作</summary><div class="audit-more-actions-body"><a class="button" href="#/case/${escapeHtml(item.id)}">查看详情</a><a class="button" href="#/slice/${escapeHtml(item.id)}">AI 切片</a><a class="button" href="#/card/${escapeHtml(item.id)}">卡片预览</a><a class="button" href="#/runs">AI 链路</a></div></details>`;
}

function renderFailedAttemptPanel(failedAttemptPayload = null) {
  if (!failedAttemptPayload) return "";
  const error = failedAttemptPayload.error ?? {};
  const runId = failedAttemptPayload.run_id ?? "";

  return `
    <section class="panel">
      <div class="tag-row">
        ${badge("本次重新生成失败", "coral")}
        ${badge(error.code ?? "request_error", "coral")}
        ${runId ? badge(`run_id: ${runId}`, "amber") : ""}
      </div>
      <p class="notice warning">
        本次重新生成失败：${escapeHtml(error.code ?? "request_error")} / ${escapeHtml(error.message ?? "unknown error")}
        已保留上一次缓存结果。
      </p>
      ${runId ? `<p><a class="button" href="#/runs?run_id=${encodeURIComponent(runId)}">查看本次失败运行记录</a></p>` : ""}
    </section>
  `;
}

function renderAuditRunPanel(payload = {}, runLabel = "已缓存文章审查") {
  const validation = payload.validation ?? { valid: false, errors: [], warnings: [] };
  const runId = payload.run_id ?? "";
  const error = payload.error ?? null;
  const validLabel = validation.valid ? "校验通过" : "校验未通过";

  return `
    <details class="wb-fold compact">
      <summary class="wb-fold-trigger wb-fold-trigger-with-meta"><span class="wb-fold-title">AI 运行信息</span><span class="wb-fold-meta">${escapeHtml(runLabel)} · ${escapeHtml(payload.provider ?? "unknown")} · ${escapeHtml(payload.model ?? "unknown")} · ${escapeHtml(validLabel)}</span></summary>
      <div class="wb-fold-body">
        <div class="tag-row">
          ${badge(runLabel, runLabel.includes("缓存") ? "amber" : "")}
          ${badge(`模型: ${payload.model ?? "unknown"}`)}
          ${badge(`校验: ${validLabel}`, validation.valid ? "" : "coral")}
          ${error ? badge(error.code ?? "error", "coral") : ""}
        </div>
        ${runId ? `<p class="meta">run_id: ${escapeHtml(runId)}</p>` : ""}
        ${runId ? `<p><a class="button" href="#/runs?run_id=${encodeURIComponent(runId)}">查看 AI 链路运行记录</a></p>` : ""}
        ${error ? `<p class="notice warning">${escapeHtml(error.message ?? error.code ?? "Article audit failed.")}</p>` : ""}
        <p class="small">文章审查是 claim-level evidence audit：它拆分和标注多个可核查主张，不是 AI 独立判断整篇文章真假。validation 通过也不代表可发布，仍需人工复核。</p>
      </div>
    </details>
  `;
}

function renderAuditSummary(audit = {}, claimReviews = {}) {
  const summary = summarizeArticleAudit(audit, claimReviews);
  const evidence = summary.evidenceStatusCounts;
  const reviews = summary.reviewStatusCounts;

  return `
    <section class="panel">
      <h3>文章审查总览</h3>
      <div class="audit-summary-grid">
        <div class="summary-card"><strong>${summary.totalClaims}</strong><span>总主张数</span></div>
        <div class="summary-card"><strong>${evidence.supported}</strong><span>有来源支撑</span></div>
        <div class="summary-card"><strong>${evidence.contradicted}</strong><span>与来源矛盾</span></div>
        <div class="summary-card"><strong>${evidence.misleading}</strong><span>表达可能误导</span></div>
        <div class="summary-card"><strong>${evidence.insufficient}</strong><span>证据不足</span></div>
        <div class="summary-card"><strong>${evidence.out_of_scope}</strong><span>超出范围</span></div>
        <div class="summary-card"><strong>${escapeHtml(RISK_LEVEL_LABELS[summary.riskLevel] ?? summary.riskLevel ?? "未确认")}</strong><span>风险等级</span></div>
        <div class="summary-card"><strong>${summary.needsHumanReviewCount}</strong><span>需人工复核</span></div>
        <div class="summary-card"><strong>${reviews.approved}</strong><span>已通过主张复核</span></div>
      </div>
      <p class="small">审核通过只表示主张级结构化结果通过人工校验，不代表 AI 独立判断真假。</p>
    </section>
  `;
}

function renderAuditReadiness(audit = {}, claimReviews = {}) {
  const readiness = getArticleAuditReadiness(audit, claimReviews);
  return `
    <section class="panel audit-readiness-panel">
      <h3>导出准备度检查</h3>
      <div class="tag-row">
        ${badge("演示就绪状态")}
        ${badge(readiness.readyForAuditCard ? "可以进入多点辟谣卡" : "暂不能导出", readiness.readyForAuditCard ? "" : "amber")}
      </div>
      <ul class="audit-readiness-checklist">
        <li class="${readiness.hasAudit ? "pass" : "fail"}">已有文章审查<span class="sr-only">（article audit）</span>：${readiness.hasAudit ? "是" : "否"}</li>
        <li>主张总数<span class="sr-only">（claim 总数）</span>：${readiness.totalClaims}</li>
        <li class="${readiness.approvedClaims > 0 ? "pass" : "fail"}">已通过人工复核的主张<span class="sr-only">（approved claim）</span>：${readiness.approvedClaims}</li>
        <li class="${readiness.exportableClaims > 0 ? "pass" : "fail"}">满足导出条件的主张<span class="sr-only">（exportable claim）</span>：${readiness.exportableClaims}</li>
        <li class="${readiness.insufficientClaims === 0 ? "pass" : "warn"}">证据不足 / 超出范围：${readiness.insufficientClaims}</li>
      </ul>
      ${readiness.blockers.length
        ? `<ul class="check-list">${readiness.blockers.map((blocker) => `<li>${escapeHtml(blocker)}</li>`).join("")}</ul>`
        : `<p class="notice success">可以进入多点辟谣卡导出。PNG 只会导出已复核且有证据支撑的主张<span class="sr-only">（approved + evidence-backed claim）</span>。</p>`}
      <p class="small">尚无通过复核且有证据支撑的主张时，不能导出最终 PNG。<span class="sr-only">尚无 approved claim</span></p>
    </section>
  `;
}

const EVIDENCE_LABELS = { all: "全部", supported: "有来源支撑", contradicted: "与来源矛盾", misleading: "表达可能误导", insufficient: "证据不足", out_of_scope: "超出范围", unknown: "未确认" };
const CLAIM_TYPE_LABELS = { all: "全部", factual: "事实性", causal: "因果性", statistical: "统计性", recommendation: "建议性", health_advice: "健康建议", other: "其他" };
const REVIEW_STATUS_LABELS = { pending: "待复核", approved: "已通过", needs_revision: "需修改", rejected: "已拒绝" };
const EVIDENCE_SUFFICIENCY_LABELS = { sufficient: "充分", partial: "部分", insufficient: "不足", unknown: "未确认" };
const RISK_LEVEL_LABELS = { high: "高", medium: "中", low: "低", unknown: "未确认" };
const SOURCE_STATUS_LABELS = { verified: "已核验来源", pending_review: "待核验来源", demo: "演示材料", demo_seed: "演示材料" };
function sourceStatusLabel(status) { return SOURCE_STATUS_LABELS[status] ?? "来源状态待确认"; }
const SUPPORT_LEVEL_LABELS = { strong: "强支撑", medium: "中等支撑", weak: "弱支撑" };
function supportLevelLabel(level) { return SUPPORT_LEVEL_LABELS[level] ?? "未确认"; }
const ISSUE_TYPE_LABELS = { "evidence needs tracing": "证据需追溯", "wording scope needs human review": "表达范围需人工复核", "conditions need confirmation": "适用条件需确认", "evidence needs review": "证据需复核", "source needs review": "来源需核对" };
function issueTypeLabel(type) { return ISSUE_TYPE_LABELS[type] ?? type; }

function renderAuditFilters(audit = {}) {
  const options = getArticleAuditFilterOptions(audit);
  const evidenceOptions = ["all", ...options.evidenceStatuses];
  const claimTypeOptions = ["all", ...options.claimTypes];

  return `
    <section class="panel compact-panel audit-filter-controls">
      <h3>筛选主张</h3>
      <div class="form-grid compact-form">
        <label>证据状态
          <select id="audit-filter-evidence-status">
            ${evidenceOptions.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(EVIDENCE_LABELS[value] ?? value)}</option>`).join("")}
          </select>
        </label>
        <label>主张类型
          <select id="audit-filter-claim-type">
            ${claimTypeOptions.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(CLAIM_TYPE_LABELS[value] ?? value)}</option>`).join("")}
          </select>
        </label>
        <label>人工复核
          <select id="audit-filter-review-required">
            <option value="all">全部</option>
            <option value="required">需要人工复核</option>
            <option value="not_required">不需要人工复核</option>
            <option value="approved">已通过主张复核</option>
          </select>
        </label>
      </div>
      <p class="small">筛选只改变当前页面展示，不会自动重新调用模型。</p>
    </section>
  `;
}

function renderEvidencePoints(points = []) {
  if (!points.length) {
    return `<p class="small">证据不足或尚未提供可追溯证据，需要人工确认。</p>`;
  }

  return `
    <ul class="evidence-mini-list">
      ${points.map((point) => `
        <li>
          <strong>${escapeHtml(point.source_name ?? "unknown source")}</strong>
          <p>${escapeHtml(point.source_excerpt ?? "")}</p>
          <p class="meta">${escapeHtml(point.source_url ?? "")} · 证据强度：${escapeHtml(supportLevelLabel(point.support_level))}<span class="sr-only">support_level: ${escapeHtml(point.support_level ?? "unknown")}</span></p>
        </li>
      `).join("")}
    </ul>
  `;
}

function renderClaimReviewControls(claim, review = {}) {
  const normalized = normalizeArticleClaimReview(review);
  return `
    <section class="claim-review-panel">
      <h4>主张级人工复核</h4>
      <p class="small">"已通过"只表示该主张的结构化审查通过人工复核，不代表 AI 独立判断真假，也不会把案例标记为已核验来源。<span class="sr-only">approved 只表示该 claim 的结构化审查通过人工复核 verified</span></p>
      <div class="form-grid compact-form">
        <label>复核状态
          <select class="claim-review-status" data-review-field="status">
            ${["pending", "approved", "needs_revision", "rejected"].map((status) => `
              <option value="${status}" ${normalized.status === status ? "selected" : ""}>
                ${escapeHtml(getArticleClaimReviewStatusLabel(status))}
              </option>
            `).join("")}
          </select>
        </label>
        <label>证据检查
          <select class="claim-review-evidence" data-review-field="evidence_check">
            ${["pass", "weak", "fail"].map((value) => `
              <option value="${value}" ${normalized.evidence_check === value ? "selected" : ""}>
                ${escapeHtml(getArticleClaimReviewCheckLabel(value))}
              </option>
            `).join("")}
          </select>
        </label>
        <label>文案检查
          <select class="claim-review-wording" data-review-field="wording_check">
            ${["pass", "weak", "fail"].map((value) => `
              <option value="${value}" ${normalized.wording_check === value ? "selected" : ""}>
                ${escapeHtml(getArticleClaimReviewCheckLabel(value))}
              </option>
            `).join("")}
          </select>
        </label>
      </div>
      <label>复核备注
        <textarea class="claim-review-notes" data-review-field="notes">${escapeHtml(normalized.notes)}</textarea>
      </label>
      <div class="actions">
        <button class="button save-claim-review" type="button" data-claim-id="${escapeHtml(claim.id)}">保存主张复核</button>
        ${normalized.reviewed_at ? `<span class="small">复核时间：${escapeHtml(normalized.reviewed_at)}<span class="sr-only">reviewed_at</span></span>` : ""}
      </div>
    </section>
  `;
}

function renderEvidenceCandidate(candidate) {
  if (!candidate.hasCandidate) {
    return `
      <section class="evidence-candidate-panel evidence-candidate-empty">
        <h4>本地权威证据候选</h4>
        <p class="small">暂无本地权威证据候选。用户导入文章不能当作权威来源，仍需人工复核。</p>
      </section>
    `;
  }

  return `
    <section class="evidence-candidate-panel">
      <h4>本地权威证据候选</h4>
      <div class="tag-row">
        ${badge(candidate.candidateStatusLabel, candidate.candidateStatusTone)}
      </div>
      <dl class="compact-definition-list">
        <div><dt>来源名称</dt><dd>${escapeHtml(candidate.sourceName)}</dd></div>
        <div><dt>来源 URL</dt><dd class="meta">${escapeHtml(candidate.sourceUrl)}</dd></div>
        <div><dt>来源摘要</dt><dd>${escapeHtml(candidate.sourceExcerpt)}</dd></div>
        ${candidate.matchedTerms.length ? `<div><dt>匹配关键词</dt><dd>${candidate.matchedTerms.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join(" ")}</dd></div>` : ""}
      </dl>
      <p class="small">${escapeHtml(candidate.humanReadableSummary)}</p>
      <p class="small evidence-candidate-disclaimer">证据候选不代表自动判断真假，不等于该主张已通过复核，仍需人工确认。</p>
    </section>
  `;
}

function renderClaimMatrix(audit = {}, claimReviews = {}) {
  const summaries = getArticleAuditClaimSummaries(audit, claimReviews);
  const rawClaims = getArticleAuditClaims(audit);
  const claims = filterArticleClaims(rawClaims, {}, claimReviews);
  const summaryMap = Object.fromEntries(summaries.map((s) => [s.id, s]));
  if (!claims.length) {
    return `
      <section class="panel">
        <h3>多主张证据矩阵</h3>
        <p class="notice warning">当前审查结果没有可展示的 article_claims。请重新生成或人工检查模型输出。</p>
      </section>
    `;
  }

  return `
    <section class="panel audit-matrix audit-workbench" data-view="audit">
      <h3>多主张证据矩阵</h3>
      <p class="notice warning">文章审查不是 AI 独立判断整篇文章真假。证据不足的主张不能生成最终反驳，必须保留"当前证据不足 / 需要人工确认"。</p>
      <div class="audit-claim-list">
        ${claims.map((claim, index) => {
          const review = claimReviews[claim.id] ?? {};
          const summary = summaryMap[claim.id];
          const candidate = summary?.evidenceCandidate ?? { hasCandidate: false };
          const isInsufficient = claim.evidence_status === "insufficient" || claim.evidence_status === "out_of_scope";
          return `
            <article class="audit-claim-card${isInsufficient ? ' claim-insufficient' : ''}${review.status === 'approved' ? ' claim-approved' : ''}"
              data-claim-card
              data-evidence-status="${escapeHtml(claim.evidence_status ?? 'unknown')}"
              data-claim-type="${escapeHtml(claim.claim_type ?? 'other')}"
              data-needs-review="${escapeHtml(String(claim.needs_human_review !== false))}"
              data-review-status="${escapeHtml(review.status ?? 'pending')}">
              ${isInsufficient ? `<p class="claim-insufficient-banner">证据不足，该主张不能导出最终结论，需人工核实</p>` : ''}
              <div class="claim-card-grid">
                <div class="claim-card-main">
                  <div class="tag-row">
                    ${badge(`主张 ${index + 1}`)}
                    ${badge(CLAIM_TYPE_LABELS[claim.claim_type] ?? claim.claim_type ?? "其他")}
                    ${badge(EVIDENCE_LABELS[claim.evidence_status] ?? claim.evidence_status ?? "未确认", getEvidenceStatusTone(claim.evidence_status))}
                    ${badge(`复核：${REVIEW_STATUS_LABELS[review.status] ?? review.status ?? "待复核"}`, review.status === "approved" ? "" : "amber")}
                    ${claim.needs_human_review !== false ? badge("需人工复核", "coral") : ""}
                  </div>
                  <p class="meta">位置：${escapeHtml(claim.location ?? "unknown")}</p>
                  <h4>原文片段</h4>
                  <blockquote class="claim-quote">${escapeHtml(claim.original_quote ?? "")}</blockquote>
                  <h4>可核查主张</h4>
                  <p class="claim-statement">${escapeHtml(claim.normalized_claim ?? "")}</p>
                  <h4>问题类型</h4>
                  <p>${asArray(claim.issue_types).map((type) => `<span class="tag amber">${escapeHtml(issueTypeLabel(type))}</span>`).join(" ") || "暂无"}</p>
                </div>
                <aside class="claim-card-side">
                  <h4>证据来源</h4>
                  ${renderEvidencePoints(asArray(claim.evidence_points))}
                  <h4>推理说明</h4>
                  <p class="small claim-reasoning-hint">该说明来自结构化审查草稿，需人工复核。</p>
                  <details class="run-subsection claim-reasoning-fold">
                    <summary>查看模型 / 演示备注</summary>
                    <p>${escapeHtml(claim.reasoning ?? "")}</p>
                    ${claim.confidence_notes ? `<p class="small">${escapeHtml(claim.confidence_notes)}</p>` : ""}
                  </details>
                  ${renderEvidenceCandidate(candidate)}
                  ${renderClaimReviewControls(claim, review)}
                </aside>
              </div>
            </article>
          `;
        }).join("")}
      </div>
    </section>
  `;
}

function renderOverallAssessment(audit = {}) {
  const assessment = audit.overall_assessment ?? {};
  return `
    <section class="panel">
      <div class="tag-row">
        ${badge(`证据充分性：${escapeHtml(EVIDENCE_SUFFICIENCY_LABELS[audit.evidence_sufficiency] ?? audit.evidence_sufficiency ?? "未确认")}`, audit.evidence_sufficiency === "insufficient" ? "amber" : "")}
        ${badge(`风险等级：${escapeHtml(RISK_LEVEL_LABELS[assessment.risk_level] ?? assessment.risk_level ?? "未确认")}`, assessment.risk_level === "high" ? "coral" : "amber")}
        ${audit.needs_human_review !== false ? badge("需人工复核", "coral") : ""}
      </div>
      <h3>文章级风险摘要</h3>
      <p>${escapeHtml(assessment.summary ?? "暂无文章级摘要。")}</p>
      <p><strong>主要问题类型：</strong>${asArray(assessment.main_issue_types).map((type) => `<span class="tag amber">${escapeHtml(issueTypeLabel(type))}</span>`).join(" ") || "暂无"}</p>
      <h4>不能确定的内容</h4>
      ${asArray(assessment.cannot_determine).length
        ? `<ul class="check-list">${asArray(assessment.cannot_determine).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
        : `<p class="small">暂无。</p>`}
    </section>
  `;
}

function bindAuditFilters(root) {
  const evidenceSelect = root.querySelector("#audit-filter-evidence-status");
  const claimTypeSelect = root.querySelector("#audit-filter-claim-type");
  const reviewRequiredSelect = root.querySelector("#audit-filter-review-required");
  const cards = [...root.querySelectorAll("[data-claim-card]")];

  if (!evidenceSelect || !claimTypeSelect || !reviewRequiredSelect || !cards.length) return;

  function applyFilters() {
    const evidenceStatus = evidenceSelect.value;
    const claimType = claimTypeSelect.value;
    const reviewRequired = reviewRequiredSelect.value;

    for (const card of cards) {
      const evidenceMatch = evidenceStatus === "all" || card.dataset.evidenceStatus === evidenceStatus;
      const claimTypeMatch = claimType === "all" || card.dataset.claimType === claimType;
      const reviewMatch = reviewRequired === "all"
        || (reviewRequired === "required" && card.dataset.needsReview === "true")
        || (reviewRequired === "not_required" && card.dataset.needsReview === "false")
        || (reviewRequired === "approved" && card.dataset.reviewStatus === "approved");
      card.hidden = !(evidenceMatch && claimTypeMatch && reviewMatch);
    }
  }

  evidenceSelect.addEventListener("change", applyFilters);
  claimTypeSelect.addEventListener("change", applyFilters);
  reviewRequiredSelect.addEventListener("change", applyFilters);
}

function bindClaimReviewControls(root, context, item, payload) {
  root.querySelectorAll(".save-claim-review").forEach((button) => {
    button.addEventListener("click", () => {
      const card = button.closest("[data-claim-card]");
      const claimId = button.dataset.claimId ?? "";
      if (!card || !claimId) return;

      const patch = {
        status: card.querySelector(".claim-review-status")?.value ?? "pending",
        evidence_check: card.querySelector(".claim-review-evidence")?.value ?? "weak",
        wording_check: card.querySelector(".claim-review-wording")?.value ?? "weak",
        notes: card.querySelector(".claim-review-notes")?.value ?? ""
      };
      context.store.updateArticleAuditReview(item.id, claimId, patch);
      renderAuditPayload(root, item, payload, context, "已缓存文章审查");
    });
  });
}

function renderAuditPayload(root, item, payload, context, runLabel = "已缓存文章审查", failedAttemptPayload = null) {
  const validation = payload?.validation ?? { valid: false, errors: [], warnings: [] };
  const audit = payload?.result ?? {};
  const claimReviews = context.store.getArticleAuditReviews?.(item.id) ?? {};
  const summary = payload?.ok ? summarizeArticleAudit(audit, claimReviews) : null;
  const readiness = payload?.ok ? getArticleAuditReadiness(audit, claimReviews) : null;
  const body = `
    <section data-view="audit">
      <section class="audit-wb-header">
        <div class="audit-wb-left">
          <div class="tag-row">
            ${badge(sourceStatusLabel(item.source_status), item.source_status === "verified" ? "" : "amber")}<span class="sr-only">${escapeHtml(item.source_status ?? "unknown")}</span>
            ${badge("不是 AI 独立判断真假", "amber")}
          </div>
          <h2>${escapeHtml(item.title)}</h2>
          <p class="meta">${escapeHtml(item.source_name)} · ${escapeHtml(item.published_at)} · ${escapeHtml(item.source_url)}</p>
          <p class="small audit-wb-boundary">文章审查只拆解和标注多条可核查主张，不代表 AI 独立判断整篇文章真假</p>
        </div>
        ${summary ? `
        <div class="audit-kpi-strip">
          <div class="audit-kpi"><strong>${summary.totalClaims}</strong><span>总主张</span></div>
          <div class="audit-kpi"><strong>${summary.reviewStatusCounts.approved}</strong><span>已复核</span></div>
          <div class="audit-kpi"><strong>${readiness?.exportableClaims ?? 0}</strong><span>可导出</span></div>
          <div class="audit-kpi ${readiness?.readyForAuditCard ? "" : "warn"}"><strong>${readiness?.readyForAuditCard ? "是" : "否"}</strong><span>可进入卡片</span></div>
        </div>
        ` : ""}
      </section>
      ${renderFailedAttemptPanel(failedAttemptPayload)}
      ${renderAuditRunPanel(payload, runLabel)}
      ${renderValidationIssues("结构校验错误", validation.errors ?? [], "coral")}
      ${renderValidationIssues("结构校验提醒", validation.warnings ?? [], "amber")}
      ${payload?.ok ? `${renderAuditSummary(audit, claimReviews)}${renderAuditReadiness(audit, claimReviews)}${renderAuditFilters(audit)}${renderOverallAssessment(audit)}${renderClaimMatrix(audit, claimReviews)}` : ""}
    </section>
  `;

  renderLayout(root, "文章证据工作台", body, renderAuditToolbar(item, true));
  bindAuditButtons(root, context, item, payload);
  bindAuditFilters(root);
  bindClaimReviewControls(root, context, item, payload);
}

function renderEmptyAuditPage(root, item, context) {
  renderLayout(
    root,
    "文章证据工作台",
    `
      <section class="panel" data-view="audit">
        <div class="tag-row">
          ${badge("尚未生成文章审查", "amber")}
          ${badge("不会自动调用 /api/article-audit")}
        </div>
        <h2>${escapeHtml(item.title)}</h2>
        <p class="meta">${escapeHtml(item.source_name)} · ${escapeHtml(item.published_at)} · ${escapeHtml(item.source_url)}</p>
        <p>点击"生成文章审查"后，系统才会调用后端模型，把文章拆成多个可核查主张并生成多主张证据矩阵。</p>
        <p class="notice warning">审查输出是结构化草稿，不是 AI 独立判断真假；证据不足或超出范围的主张必须进入人工复核，不能生成最终结论。<span class="sr-only">insufficient out_of_scope</span></p>
      </section>
    `,
    renderAuditToolbar(item, false)
  );
  bindAuditButtons(root, context, item, null);
}

async function fetchArticleAuditPayload(item) {
  return postJson("/api/article-audit", { case: item }, "Article audit API");
}

function makeRequestErrorPayload(error) {
  return {
    ok: false,
    provider: "request",
    model: "none",
    run_id: "request-error",
    error: {
      code: "request_error",
      message: error?.message ?? "Article audit API is unavailable."
    },
    validation: {
      valid: false,
      errors: [],
      warnings: []
    }
  };
}

async function generateArticleAudit(context, item, previousPayload = null) {
  const { root, store } = context;
  renderLayout(
    root,
    "文章证据工作台",
    `
      <section class="panel" data-view="audit">
        <div class="tag-row">
          ${badge("loading")}
          ${badge("后端 /api/article-audit")}
        </div>
        <p>正在按用户操作生成文章级多主张审查。该请求不会在页面加载时自动触发。</p>
      </section>
    `,
    renderAuditToolbar(item, false)
  );

  try {
    const payload = await fetchArticleAuditPayload(item);

    if (!payload.ok && previousPayload?.ok) {
      renderAuditPayload(root, item, previousPayload, context, "已缓存文章审查", payload);
      return;
    }

    store.setArticleAudit(item.id, payload);
    renderAuditPayload(root, item, payload, context, "刚刚生成文章审查");
  } catch (error) {
    const payload = makeRequestErrorPayload(error);
    if (previousPayload?.ok) {
      renderAuditPayload(root, item, previousPayload, context, "已缓存文章审查", payload);
      return;
    }
    store.setArticleAudit(item.id, payload);
    renderAuditPayload(root, item, payload, context, "刚刚生成文章审查");
  }
}

function bindAuditButtons(root, context, item, previousPayload) {
  const generateButton = root.querySelector("#generate-article-audit");
  const regenerateButton = root.querySelector("#regenerate-article-audit");

  if (generateButton) {
    generateButton.addEventListener("click", () => {
      generateArticleAudit(context, item, previousPayload);
    });
  }

  if (regenerateButton) {
    regenerateButton.addEventListener("click", () => {
      generateArticleAudit(context, item, previousPayload);
    });
  }
}

export function renderAuditPage(context, id) {
  const { root, store } = context;
  const item = store.getCase(id);
  if (!item) {
    renderLayout(root, "文章证据工作台", `<section class="panel" data-view="audit"><p>未找到案例。</p></section>`);
    return;
  }

  const cachedPayload = store.getArticleAudit(item.id);
  if (cachedPayload) {
    renderAuditPayload(root, item, cachedPayload, context, "已缓存文章审查");
    return;
  }

  renderEmptyAuditPage(root, item, context);
}
