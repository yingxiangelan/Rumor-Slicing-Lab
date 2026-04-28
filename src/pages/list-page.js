import { badge } from "../components/badge.js";
import { renderDemoFlow } from "../components/demo-flow.js";
import { renderLayout } from "../components/layout.js";
import { buildPendingArticleCase } from "../core/case-builder.js";
import { evaluateCaseQuality, summarizeCaseQuality } from "../core/case-quality.js";
import { getCategoryLabel } from "../core/categories.js";
import { escapeHtml } from "../core/html.js";
import { getSourceStatusLabel, getSourceStatusTone } from "../core/source-status.js";

/* ── helpers ─────────────────────── */

function qualityPill(label, ok) {
  return `<span class="quality-pill ${ok ? "" : "muted"}">${escapeHtml(label)}：${ok ? "是" : "否"}</span>`;
}

function materialQualityPill(quality) {
  const label = {
    full_text: "完整原文",
    excerpt: "原文节选",
    summary: "来源摘要",
    demo: "演示材料"
  }[quality.sourceMaterialType] ?? "材料待确认";
  const tone = quality.sourceMaterialIsFullText ? "" : "muted";
  return `<span class="quality-pill ${tone}">材料粒度：${escapeHtml(label)}</span>`;
}

function pickPrimaryAction(item, quality) {
  if (quality.hasExportableCard) {
    return { label: "生成多点卡片", href: `#/audit-card/${item.id}` };
  }
  if (quality.hasArticleAudit) {
    return { label: "继续审查", href: `#/audit/${item.id}` };
  }
  return { label: "查看来源", href: `#/case/${item.id}` };
}

function caseStageLabel(quality) {
  if (quality.hasExportableCard) return "可生成多点卡片";
  if (quality.hasArticleAudit) return "待主张复核";
  if (quality.sourceCompleteness.complete) return "待文章审查";
  return "待补来源";
}

function caseStageTone(quality) {
  if (quality.hasExportableCard) return "";
  if (quality.hasArticleAudit) return "amber";
  return "amber";
}

/* ── task cards ──────────────────── */

function buildTaskCards(cases, qualityById) {
  const cards = [];
  const bestCase = cases.find((c) => {
    const q = qualityById.get(c.id);
    return q && q.hasArticleAudit && !q.hasExportableCard;
  }) ?? cases.find((c) => qualityById.get(c.id)?.hasArticleAudit);

  if (bestCase) {
    const q = qualityById.get(bestCase.id);
    const action = pickPrimaryAction(bestCase, q);
    cards.push({ label: "推荐继续处理", title: bestCase.title, meta: `${bestCase.source_name} · ${bestCase.published_at}`, action: { ...action, primary: true } });
  }

  const pendingCases = cases.filter((c) => c.needs_human_review);
  if (pendingCases.length) {
    const first = pendingCases[0];
    cards.push({ label: "待人工复核", title: `${pendingCases.length} 条案例需要人工复核`, meta: `首条：${first.title}`, action: { label: "进入复核", href: `#/audit/${first.id}`, primary: false } });
  }

  const exportable = cases.filter((c) => qualityById.get(c.id)?.hasExportableCard);
  if (exportable.length) {
    const first = exportable[0];
    cards.push({ label: "可导出卡片", title: `${exportable.length} 条案例有 approved claim`, meta: `首条：${first.title}`, action: { label: "生成卡片", href: `#/audit-card/${first.id}`, primary: false } });
  }

  return cards;
}

function renderTaskCards(taskCards) {
  if (!taskCards.length) return `<p class="small">暂无推荐任务。请先导入材料或运行文章审查。</p>`;
  return taskCards.map((card) => `
    <article class="wb-task-card">
      <span class="wb-task-label">${escapeHtml(card.label)}</span>
      <strong>${escapeHtml(card.title)}</strong>
      <span class="wb-task-meta">${escapeHtml(card.meta)}</span>
      <a class="button ${card.action.primary ? "primary" : ""}" href="${escapeHtml(card.action.href)}">${escapeHtml(card.action.label)}</a>
    </article>
  `).join("");
}

function renderArticleAuditEntry(recommended = []) {
  const sampleHref = recommended[0]?.id ? `#/case/${escapeHtml(recommended[0].id)}` : "#/manage";

  return `
    <section class="article-audit-entry panel">
      <div class="article-audit-entry-copy">
        <span class="eyebrow">文章级证据工作台</span>
        <h2>检查一篇文章中的可疑说法</h2>
        <p>粘贴文章正文，系统会先拆分多条可核查主张，再进入证据工作台。没有权威证据时不会强行判假。</p>
        <p class="notice warning">用户粘贴内容是待审材料，不是权威结论。AI 只做主张拆解和证据匹配辅助，所有结果需要人工复核。</p>
        <p class="small">AI 不会直接判断整篇文章真假；没有证据不能生成可发布结论。新增文章会进入待审状态，并始终需要人工复核。</p>
      </div>
      <form class="article-audit-entry-form" data-article-audit-entry-form>
        <label>
          <span>文章标题</span>
          <input name="title" type="text" placeholder="可留空，默认使用“待审文章”">
        </label>
        <label>
          <span>文章来源 / 作者 / 平台（可选）</span>
          <input name="source_name" type="text" placeholder="例如：用户转发文章、某平台文章">
        </label>
        <label>
          <span>来源 URL（可选）</span>
          <input name="source_url" type="url" placeholder="https://example.com/article">
        </label>
        <label>
          <span>文章正文</span>
          <textarea name="raw_text" rows="7" required placeholder="请先粘贴需要审查的文章正文。用户粘贴内容只能作为待审材料，不能作为权威来源。"></textarea>
        </label>
        <div class="notice warning" data-article-audit-entry-error hidden></div>
        <div class="actions">
          <button class="button primary" type="submit">进入文章证据工作台</button>
          <a class="button" href="#/manage">导入 URL</a>
          <a class="button" href="${sampleHref}">查看示范案例</a>
          <a class="button" href="#/runs">AI 链路</a>
        </div>
      </form>
    </section>
  `;
}

/* ── compact case card ───────────── */

function renderCompactCaseCard(item, quality) {
  const action = pickPrimaryAction(item, quality);
  const stage = caseStageLabel(quality);
  const stageTone = caseStageTone(quality);

  return `
    <article class="case-card"
      data-case-card
      data-demo-ready="${quality.demoReadinessScore >= 6 && !quality.blockers.length ? "true" : "false"}"
      data-missing-source="${quality.sourceCompleteness.complete ? "false" : "true"}"
      data-needs-review="${item.needs_human_review ? "true" : "false"}"
      data-exportable-card="${quality.hasExportableCard ? "true" : "false"}">
      <div class="tag-row">
        ${badge(getCategoryLabel(item.category))}
        ${badge(getSourceStatusLabel(item.source_status), getSourceStatusTone(item.source_status))}
        ${badge(stage, stageTone)}
      </div>
      <h2>${escapeHtml(item.title)}</h2>
      <p class="meta">${escapeHtml(item.source_name)} · ${escapeHtml(item.published_at)}</p>
      <p>${escapeHtml(item.plain_language_summary)}</p>
      <div class="case-card-footer">
        <a class="button primary" href="${escapeHtml(action.href)}">${escapeHtml(action.label)}</a>
        <a class="button" href="#/case/${escapeHtml(item.id)}">详情</a>
      </div>
      <details class="case-card-more">
        <summary>数据质量详情</summary>
        <div class="case-quality-grid" aria-label="数据质量状态">
          ${qualityPill("来源元数据完整（来源完整）", quality.sourceCompleteness.complete)}
          ${materialQualityPill(quality)}
          ${qualityPill("证据可追溯", quality.hasTraceableEvidence)}
          ${qualityPill("已审查", quality.hasArticleAudit)}
          ${qualityPill("可导出卡片", quality.hasExportableCard)}
        </div>
        ${item.images?.some((image) => image.ocr_text) ? `<p class="small">${badge("含 OCR", "coral")}</p>` : ""}
        ${quality.sourceMaterialType === "summary" ? `<p class="small warning-text">来源摘要 / 需答辩前复核原文</p>` : ""}
        ${quality.blockers.length ? `
          <ul class="blocker-list">
            ${quality.blockers.slice(0, 3).map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
          </ul>
        ` : `<p class="small">当前案例质量状态适合进入答辩演示链路。</p>`}
      </details>
    </article>
  `;
}

/* ── main ─────────────────────────── */

export function renderListPage({ root, store }) {
  const cases = store.getCases();
  const qualityById = new Map(cases.map((item) => [
    item.id,
    evaluateCaseQuality(item, {
      sliceRun: store.getSliceRun(item.id),
      articleAudit: store.getArticleAudit(item.id),
      claimReviews: store.getArticleAuditReviews(item.id),
      cardDraft: store.getCardDraft(item.id)
    })
  ]));
  const qualitySummary = summarizeCaseQuality(cases, qualityById);
  const totalReview = cases.filter((item) => item.needs_human_review).length;
  const verifiedTotal = cases.filter((item) => item.source_status === "verified").length;
  const taskCards = buildTaskCards(cases, qualityById);

  const ranked = [...cases].sort((a, b) => {
    const qa = qualityById.get(a.id);
    const qb = qualityById.get(b.id);
    return (qb?.demoReadinessScore ?? 0) - (qa?.demoReadinessScore ?? 0);
  });
  const recommended = ranked.slice(0, 3);
  const rest = ranked.slice(3);

  const statusLine = `${cases.length} 个案例 · ${verifiedTotal} 条已核验 · ${totalReview} 条待复核 · ${qualitySummary.exportableCards} 条可导出`;

  const body = `
    ${renderArticleAuditEntry(recommended)}

    <section class="wb-hero">
      <div class="wb-hero-text">
        <h2 class="wb-hero-title">基于来源材料的多主张证据审查与辟谣信息设计工具</h2>
        <p class="wb-hero-boundary">AI 负责结构化转译和表达辅助，不独立判断真假</p>
      </div>
      <div class="wb-hero-actions">
        <a class="button primary" href="#/manage">导入材料</a>
        ${recommended.length ? `<a class="button" href="#/audit/${escapeHtml(recommended[0].id)}">继续处理推荐案例</a>` : ""}
        <a class="button" href="#/runs">查看 AI 链路</a>
      </div>
    </section>

    <section class="wb-section">
      <h3 class="wb-section-title">推荐任务</h3>
      <div class="wb-task-grid">
        ${renderTaskCards(taskCards)}
      </div>
    </section>

    <details class="wb-fold compact">
      <summary class="wb-fold-trigger wb-fold-trigger-with-meta"><span class="wb-fold-title">工作台状态</span><span class="wb-fold-meta">${escapeHtml(statusLine)}</span></summary>
      <div class="wb-fold-body">
        <div class="dashboard-summary case-dashboard">
          <article class="summary-card"><span>案例总数</span><strong>${cases.length}</strong></article>
          <article class="summary-card"><span>已核验来源</span><strong>${verifiedTotal}</strong></article>
          <article class="summary-card"><span>待复核</span><strong>${totalReview}</strong></article>
          <article class="summary-card"><span>可导出卡片</span><strong>${qualitySummary.exportableCards}</strong></article>
        </div>
        <p class="small">AI 只做结构化转译，不独立裁判真假。所有案例需要来源证据和人工复核。</p>
      </div>
    </details>

    <details class="wb-fold">
      <summary class="wb-fold-trigger">打开答辩演示路径</summary>
      <div class="wb-fold-body">
        ${renderDemoFlow(cases, store)}
      </div>
    </details>

    <section class="wb-section">
      <h3 class="wb-section-title">推荐案例</h3>
      <section class="case-grid" data-view="list">
        ${recommended.map((item) => renderCompactCaseCard(item, qualityById.get(item.id))).join("")}
      </section>
    </section>

    ${rest.length ? `
    <details class="wb-fold">
      <summary class="wb-fold-trigger">查看全部案例列表（${rest.length} 条）</summary>
      <div class="wb-fold-body">
        <section class="panel case-library-filter">
          <div>
            <h3>案例库质量筛选</h3>
            <p class="small">筛选只帮助定位案例，不改变案例状态；待复核状态不会被自动标记为已核验。</p>
          </div>
          <div class="actions" role="group" aria-label="案例库筛选">
            <button class="button primary" type="button" data-case-filter="all">全部</button>
            <button class="button" type="button" data-case-filter="demo_ready">适合演示</button>
            <button class="button" type="button" data-case-filter="missing_source">待补来源</button>
            <button class="button" type="button" data-case-filter="needs_review">待复核</button>
            <button class="button" type="button" data-case-filter="exportable_card">可生成多点卡片</button>
          </div>
        </section>
        <section class="case-grid">
          ${rest.map((item) => renderCompactCaseCard(item, qualityById.get(item.id))).join("")}
        </section>
      </div>
    </details>
    ` : ""}
  `;

  renderLayout(root, "证据工作台", body, `<a class="button" href="#/manage">导入材料</a>`);
  bindArticleAuditEntry(root, store);
  bindCaseLibraryFilters(root);
}

function bindArticleAuditEntry(root, store) {
  const form = root.querySelector("[data-article-audit-entry-form]");
  const errorBox = root.querySelector("[data-article-audit-entry-error]");
  if (!form) return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const result = buildPendingArticleCase({
      title: formData.get("title"),
      source_name: formData.get("source_name"),
      source_url: formData.get("source_url"),
      raw_text: formData.get("raw_text")
    });

    if (!result.ok) {
      if (errorBox) {
        errorBox.hidden = false;
        errorBox.textContent = result.errors.join(" ");
      }
      return;
    }

    store.addCase(result.caseItem);
    window.location.hash = `#/audit/${result.caseItem.id}`;
  });
}

function bindCaseLibraryFilters(root) {
  const buttons = [...root.querySelectorAll("[data-case-filter]")];
  const cards = [...root.querySelectorAll("[data-case-card]")];
  if (!buttons.length || !cards.length) return;

  function matches(card, filter) {
    if (filter === "all") return true;
    if (filter === "demo_ready") return card.dataset.demoReady === "true";
    if (filter === "missing_source") return card.dataset.missingSource === "true";
    if (filter === "needs_review") return card.dataset.needsReview === "true";
    if (filter === "exportable_card") return card.dataset.exportableCard === "true";
    return true;
  }

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.caseFilter ?? "all";
      buttons.forEach((item) => item.classList.toggle("primary", item === button));
      cards.forEach((card) => {
        card.hidden = !matches(card, filter);
      });
    });
  });
}
