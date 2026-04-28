import { badge } from "../components/badge.js";
import { renderLayout } from "../components/layout.js";
import {
  renderReviewSelect,
  reviewStatusTone
} from "../components/review-controls.js";
import { escapeHtml } from "../core/html.js";
import {
  applyReviewUpdate,
  getReviewCheckLabel,
  getReviewStatusLabel,
  normalizeReview
} from "../core/review-state.js";
import { getSourceStatusLabel, getSourceStatusTone } from "../core/source-status.js";

const filterLabels = {
  all: "全部",
  pending: "待审核",
  needs_revision: "需要修改",
  approved: "已通过",
  high_risk: "高风险"
};

function getCurrentFilter() {
  const query = new URLSearchParams((window.location.hash.split("?")[1] ?? ""));
  return query.get("filter") || "all";
}

function reviewSummary(cases) {
  const summary = {
    total: cases.length,
    pending: 0,
    approved: 0,
    needs_revision: 0,
    rejected: 0,
    needs_human_review: 0
  };

  for (const item of cases) {
    const review = normalizeReview(item.review);
    summary[review.status] = (summary[review.status] ?? 0) + 1;
    if (item.needs_human_review) summary.needs_human_review += 1;
  }

  return {
    ...summary,
    approved_ratio: summary.total ? Math.round(summary.approved / summary.total * 100) : 0
  };
}

function qualityState(value) {
  if (value === "pass") return "good";
  if (value === "fail") return "risky";
  return "unchecked";
}

function qualityTone(state) {
  if (state === "good") return "";
  if (state === "risky") return "coral";
  return "amber";
}

function renderQualityBadge(value) {
  const state = qualityState(value);
  return badge(`${state}: ${getReviewCheckLabel(value)}`, qualityTone(state));
}

function isHighRisk(item) {
  const review = normalizeReview(item.review);
  return review.status === "rejected"
    || review.field_accuracy === "fail"
    || review.evidence_traceability === "fail"
    || review.logic_clarity === "fail"
    || review.card_safety === "fail";
}

function filterCases(cases, filter) {
  if (filter === "pending") {
    return cases.filter((item) => normalizeReview(item.review).status === "pending");
  }
  if (filter === "needs_revision") {
    return cases.filter((item) => normalizeReview(item.review).status === "needs_revision");
  }
  if (filter === "approved") {
    return cases.filter((item) => normalizeReview(item.review).status === "approved");
  }
  if (filter === "high_risk") {
    return cases.filter(isHighRisk);
  }
  return cases;
}

function renderSummary(summary) {
  return `
    <section class="dashboard-summary review-summary-grid">
      <article class="summary-card"><span>总案例数</span><strong>${summary.total}</strong></article>
      <article class="summary-card"><span>pending</span><strong>${summary.pending}</strong></article>
      <article class="summary-card"><span>approved</span><strong>${summary.approved}</strong></article>
      <article class="summary-card"><span>needs_revision</span><strong>${summary.needs_revision}</strong></article>
      <article class="summary-card"><span>rejected</span><strong>${summary.rejected}</strong></article>
      <article class="summary-card"><span>需要人工复核</span><strong>${summary.needs_human_review}</strong></article>
      <article class="summary-card"><span>已通过比例</span><strong>${summary.approved_ratio}%</strong></article>
    </section>
  `;
}

function renderFilters(activeFilter) {
  return `
    <nav class="review-filter" aria-label="人工评测筛选">
      ${Object.entries(filterLabels).map(([value, label]) => `
        <a class="button ${value === activeFilter ? "primary" : ""}" data-review-filter="${escapeHtml(value)}" href="#/review?filter=${escapeHtml(value)}">${escapeHtml(label)}</a>
      `).join("")}
    </nav>
  `;
}

function renderQualityTable(cases) {
  return `
    <section class="panel quality-summary">
      <h3>案例评测表</h3>
      <p class="small">good / needs_revision / risky / unchecked 用于展示质量控制状态，不是事实真假判断。</p>
      <table class="status-table review-quality-table">
        <thead>
          <tr>
            <th>title</th>
            <th>source_status</th>
            <th>review.status</th>
            <th>fields_accuracy</th>
            <th>evidence_traceability</th>
            <th>refutation_clarity</th>
            <th>card_restraint</th>
            <th>notes</th>
          </tr>
        </thead>
        <tbody>
          ${cases.map((item) => {
            const review = normalizeReview(item.review);
            return `
              <tr>
                <td><a href="#/case/${escapeHtml(item.id)}">${escapeHtml(item.title)}</a></td>
                <td>${badge(getSourceStatusLabel(item.source_status), getSourceStatusTone(item.source_status))}</td>
                <td>${badge(getReviewStatusLabel(review.status), reviewStatusTone(review.status))}</td>
                <td>${renderQualityBadge(review.field_accuracy)}</td>
                <td>${renderQualityBadge(review.evidence_traceability)}</td>
                <td>${renderQualityBadge(review.logic_clarity)}</td>
                <td>${renderQualityBadge(review.card_safety)}</td>
                <td>${escapeHtml(review.notes || "unchecked")}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </section>
  `;
}

function bindReviewForms(context) {
  document.querySelectorAll("[data-review-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const caseId = form.dataset.caseId;
      const values = Object.fromEntries(new FormData(form).entries());
      context.store.updateCase(caseId, (item) => applyReviewUpdate(item, {
        status: values.status,
        field_accuracy: values.field_accuracy,
        evidence_traceability: values.evidence_traceability,
        logic_clarity: values.logic_clarity,
        card_safety: values.card_safety,
        notes: values.notes
      }));
      renderReviewPage(context);
    });
  });
}

function renderReviewForm(item) {
  const review = normalizeReview(item.review);
  return `
    <article class="panel review-item">
      <div class="tag-row">
        ${badge(getSourceStatusLabel(item.source_status), getSourceStatusTone(item.source_status))}
        ${badge(getReviewStatusLabel(review.status), reviewStatusTone(review.status))}
        ${badge(item.needs_human_review ? "需要人工复核" : "已复核", item.needs_human_review ? "coral" : "")}
      </div>
      <h3>${escapeHtml(item.title)}</h3>
      <p class="meta">${escapeHtml(item.source_name)} / ${escapeHtml(item.published_at)}</p>
      <form class="review-form" data-review-form data-case-id="${escapeHtml(item.id)}">
        <label>字段准确性
          ${renderReviewSelect("field_accuracy", review.field_accuracy, [
            ["unchecked", "unchecked"],
            ["pass", "good"],
            ["fail", "risky"]
          ])}
        </label>
        <label>证据可追溯性
          ${renderReviewSelect("evidence_traceability", review.evidence_traceability, [
            ["unchecked", "unchecked"],
            ["pass", "good"],
            ["fail", "risky"]
          ])}
        </label>
        <label>反驳逻辑清晰度
          ${renderReviewSelect("logic_clarity", review.logic_clarity, [
            ["unchecked", "unchecked"],
            ["pass", "good"],
            ["fail", "risky"]
          ])}
        </label>
        <label>卡片文案克制性
          ${renderReviewSelect("card_safety", review.card_safety, [
            ["unchecked", "unchecked"],
            ["pass", "good"],
            ["fail", "risky"]
          ])}
        </label>
        <label>审核结论
          ${renderReviewSelect("status", review.status, [
            ["pending", "待审核"],
            ["approved", "通过"],
            ["needs_revision", "needs_revision"],
            ["rejected", "rejected"]
          ])}
        </label>
        <label class="full">审核备注
          <textarea name="notes" class="review-notes" placeholder="说明字段、证据、逻辑或卡片文案需要调整的地方">${escapeHtml(review.notes)}</textarea>
        </label>
        <div class="actions full">
          <button class="button primary save-review" type="submit">保存审核</button>
          <a class="button" href="#/case/${escapeHtml(item.id)}">详情</a>
          <a class="button" href="#/slice/${escapeHtml(item.id)}">AI 切片</a>
          <a class="button" href="#/card/${escapeHtml(item.id)}">卡片</a>
        </div>
      </form>
    </article>
  `;
}

export function renderReviewPage(context) {
  const cases = context.store.getCases();
  const activeFilter = getCurrentFilter();
  const visibleCases = filterCases(cases, activeFilter);
  const summary = reviewSummary(cases);
  const body = `
    <section data-view="review">
      <div class="page-intro">
        <p class="notice warning">审核通过只表示结构化结果和卡片文案通过人工校验，不代表 AI 独立判断真假；来源证据仍然是依据。</p>
        <p class="small">评测页是质量控制，不是自动判定系统。</p>
      </div>
      ${renderSummary(summary)}
      ${renderFilters(activeFilter)}
      ${renderQualityTable(visibleCases)}
      <div class="review-list">
        ${visibleCases.map(renderReviewForm).join("")}
      </div>
    </section>
  `;

  renderLayout(context.root, "人工评测 / 质量控制", body);
  bindReviewForms(context);
}
