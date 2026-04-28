import { badge } from "../components/badge.js";
import { renderCaseActions } from "../components/case-actions.js";
import { renderLayout } from "../components/layout.js";
import { reviewStatusTone } from "../components/review-controls.js";
import { getCategoryLabel } from "../core/categories.js";
import { escapeHtml } from "../core/html.js";
import {
  getReviewCheckLabel,
  getReviewStatusLabel,
  normalizeReview
} from "../core/review-state.js";
import { getSourceStatusLabel, getSourceStatusTone } from "../core/source-status.js";
import { collectCaseOcr } from "../services/mock-ocr.js";

function getSourceMaterialLabel(type = "") {
  return {
    full_text: "原文正文",
    excerpt: "原文节选",
    summary: "人工整理摘要",
    demo: "演示材料"
  }[type] ?? "来源材料";
}

export function renderDetailPage({ root, store }, id) {
  const item = store.getCase(id);
  if (!item) {
    renderLayout(root, "谣言详情", `
      <section class="panel" data-view="detail">
        <p class="notice warning">未找到案例。</p>
        <p class="small">请返回案例列表，选择一个可追溯来源的案例继续查看。</p>
        <div class="actions">
          <a class="button" href="#/">返回案例列表</a>
        </div>
      </section>
    `);
    return;
  }

  const ocr = collectCaseOcr(item);
  const review = normalizeReview(item.review);
  const sourceMaterialType = item.source_material_type ?? (item.source_status === "demo" ? "demo" : "summary");
  const sourceMaterialLabel = getSourceMaterialLabel(sourceMaterialType);
  const body = `
    <section class="detail-grid" data-view="detail">
      <article class="panel source-panel">
        <div class="tag-row">
          ${badge(getCategoryLabel(item.category))}
          ${badge(getSourceStatusLabel(item.source_status), getSourceStatusTone(item.source_status))}
          ${badge(item.verdict, "amber")}
          ${badge(item.needs_human_review ? "needs_human_review: true" : "needs_human_review: false", item.needs_human_review ? "coral" : "")}
        </div>
        <h2>${escapeHtml(item.title)}</h2>
        <p class="meta"><strong>source_title：</strong>${escapeHtml(item.source_title ?? item.title)}</p>
        <p class="meta"><strong>source_material_type：</strong>${escapeHtml(sourceMaterialType)} · ${escapeHtml(sourceMaterialLabel)}</p>
        <p class="meta"><strong>source_material_note：</strong>${escapeHtml(item.source_material_note ?? "未提供来源材料粒度说明。")}</p>
        <p class="meta">发布机构：${escapeHtml(item.source_name)} · 发布时间：${escapeHtml(item.published_at)}</p>
        <p class="meta">来源链接：${escapeHtml(item.source_url)}</p>
        <p class="meta">是否已核验：${item.source_status === "verified" ? "是" : "否"} · 是否需要人工复核：${item.needs_human_review ? "是" : "否"}</p>
        <p class="notice warning">该页展示的是来源材料或演示样例，不是 AI 独立判断。AI 基于当前保存材料做结构化转译，不代表已覆盖原文全部内容；summary / excerpt 案例答辩前应人工打开来源 URL 核对原文。</p>
        <section class="source-material-section material-${escapeHtml(sourceMaterialType)}">
          <h3>${escapeHtml(sourceMaterialLabel)}</h3>
          <p class="small">当前保存材料粒度：${escapeHtml(sourceMaterialType)}。卡片、切片和文章审查都必须保留来源提示与 needs_human_review 状态。</p>
          <p class="raw-text">${escapeHtml(item.raw_text)}</p>
        </section>
      </article>
      <aside class="panel state-panel">
        <h3>图片 / OCR 待核对材料</h3>
        ${ocr.length ? ocr.map((text) => `<p>${escapeHtml(text)}</p>`).join("") : "<p>暂无图片 OCR 文本。</p>"}
        <h3>人工校验状态</h3>
        <div class="tag-row">
          ${badge(getReviewStatusLabel(review.status), reviewStatusTone(review.status))}
          ${badge(`字段：${getReviewCheckLabel(review.field_accuracy)}`, review.field_accuracy === "fail" ? "coral" : "amber")}
          ${badge(`证据：${getReviewCheckLabel(review.evidence_traceability)}`, review.evidence_traceability === "fail" ? "coral" : "amber")}
          ${badge(`逻辑：${getReviewCheckLabel(review.logic_clarity)}`, review.logic_clarity === "fail" ? "coral" : "amber")}
          ${badge(`卡片：${getReviewCheckLabel(review.card_safety)}`, review.card_safety === "fail" ? "coral" : "amber")}
        </div>
        <p>${escapeHtml(review.notes || "暂无审核备注")}</p>
        <p class="small">审核通过表示该案例结构化结果和卡片文案通过人工校验，不表示 AI 独立判定原始说法真假。</p>
      </aside>
    </section>
  `;

  renderLayout(root, "谣言详情", body, renderCaseActions(item));
}
