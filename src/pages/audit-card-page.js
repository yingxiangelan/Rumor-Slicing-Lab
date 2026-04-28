
import { renderLayout } from "../components/layout.js";
import {
  createAuditCardDraft,
  getAuditCardExportDraft,
  isExportableAuditClaim,
  validateAuditCardExport
} from "../core/audit-card-draft.js";
import { AUDIT_CARD_TEMPLATES, getAuditCardTemplate, renderAuditCardTemplate } from "../core/audit-card-templates.js";
import { exportCardDraftToPng } from "../core/card-png-exporter.js";
import { escapeHtml } from "../core/html.js";

/* ── label helpers ─────────────────────── */

const EVIDENCE_STATUS_LABELS = {
  supported: "有来源支撑", contradicted: "与来源矛盾", misleading: "表达可能误导",
  insufficient: "证据不足", out_of_scope: "超出范围", unknown: "未确认"
};
const REVIEW_STATUS_LABELS = {
  pending: "待复核", approved: "已通过", needs_revision: "需修改", rejected: "已拒绝"
};

function evidenceLabel(value) { return EVIDENCE_STATUS_LABELS[value] ?? value ?? "未确认"; }
function reviewLabel(value) { return REVIEW_STATUS_LABELS[value] ?? value ?? "待复核"; }

/* ── template options ─────────────────── */

function renderTemplateOptions(selectedId) {
  return AUDIT_CARD_TEMPLATES.map((template) => `
    <option value="${escapeHtml(template.id)}" ${template.id === selectedId ? "selected" : ""}>
      ${escapeHtml(template.name)}
    </option>
  `).join("");
}

/* ── export readiness checklist ────────── */

function renderExportChecklist(draft) {
  const hasAudit = draft.claims.length > 0;
  const exportable = draft.claims.filter((c) => isExportableAuditClaim(c));
  const pending = draft.claims.filter((c) => !isExportableAuditClaim(c));
  const hasSource = !!(draft.sourceName && draft.sourceUrl);

  return `
    <section class="acl-checklist-section">
      <h4>导出前检查</h4>
      <ul class="acl-checklist">
        <li class="${hasAudit ? "pass" : "fail"}">已有文章审查：${hasAudit ? "是" : "否"}</li>
        <li class="${exportable.length > 0 ? "pass" : "fail"}">至少需要 1 条已通过人工复核且有证据支撑的主张：当前 ${exportable.length} 条</li>
        <li class="${pending.length === 0 ? "pass" : "warn"}">待复核 / 证据不足主张：${pending.length}</li>
        <li class="${hasSource ? "pass" : "fail"}">来源名称和 URL：${hasSource ? "可见" : "缺失"}</li>
        <li>PNG 只会导出已通过复核且有证据的主张</li>
      </ul>
    </section>
  `;
}

/* ── claim selector ───────────────────── */

function renderClaimControls(draft) {
  const isExp = (claim) => isExportableAuditClaim(claim);
  const exportableClaims = draft.claims.filter(isExp);
  const reviewClaims = draft.claims.filter((claim) => !isExp(claim));

  const renderItem = (claim, index) => {
    const checked = draft.selectedClaimIds.includes(claim.id);
    const disabled = claim.reviewStatus === "rejected";
    const exportable = isExp(claim);
    return `
      <label class="acl-claim-item ${disabled ? "disabled" : ""} ${exportable ? "exportable" : "pending"}">
        <input class="audit-card-claim-checkbox" type="checkbox" value="${escapeHtml(claim.id)}" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""}>
        <span>
          <strong>${escapeHtml(claim.normalizedClaim || claim.originalQuote)}</strong>
          <small>${evidenceLabel(claim.evidenceStatus)} · ${reviewLabel(claim.reviewStatus)}<span class="sr-only">evidence_status: ${escapeHtml(claim.evidenceStatus)} / review: ${escapeHtml(claim.reviewStatus)}</span></small>
          ${exportable ? `<small class="acl-export-hint">可进入 PNG 主内容</small>` : ""}
          ${claim.evidenceStatus === "insufficient" || claim.evidenceStatus === "out_of_scope"
            ? `<small class="warning-text">当前证据不足，只能进入待复核提示，不能作为最终反驳。</small>`
            : ""}
        </span>
      </label>
    `;
  };

  const renderGroup = (title, description, claims) => `
    <section class="audit-card-claim-group">
      <h4>${escapeHtml(title)}</h4>
      <p class="small">${escapeHtml(description)}</p>
      ${claims.length ? claims.map(renderItem).join("") : `<p class="small">暂无。</p>`}
    </section>
  `;

  return `
    ${renderGroup("可导出主张", "已通过人工复核且有证据支撑，可进入 PNG 主内容。", exportableClaims)}
    ${renderGroup("待复核主张", "尚未通过复核或证据不足，只能作为预览提示。", reviewClaims)}
  `;
}

/* ── editor workspace ─────────────────── */

function renderAuditCardWorkspace(item, draft, message = "") {
  const template = getAuditCardTemplate(draft.templateId);
  return `
    <section class="audit-card-editor" data-view="audit-card">
      <div class="acl-header">
        <h2>多点辟谣卡编辑器</h2>
        <p class="notice warning">仅导出已通过人工复核且有证据支撑的主张。不是 AI 独立判断真假。</p>
      </div>

      <div class="audit-card-layout">
        <div class="acl-controls">
          ${message ? `<p id="audit-card-message" class="notice warning">${escapeHtml(message)}</p>` : `<p id="audit-card-message" class="notice warning" hidden></p>`}

          ${renderExportChecklist(draft)}

          <section class="acl-section">
            <h4>模板</h4>
            <select id="audit-card-template-select" name="templateId">
              ${renderTemplateOptions(draft.templateId)}
            </select>
            <p class="small">${escapeHtml(template.description)}</p>
          </section>

          <section class="acl-section">
            <h4>卡片信息</h4>
            <label>标题
              <input id="audit-card-title-input" value="${escapeHtml(draft.title)}">
            </label>
            <label>说明
              <textarea id="audit-card-body-input">${escapeHtml(draft.body)}</textarea>
            </label>
          </section>

          <section class="acl-section">
            <h4>选择进入卡片的主张</h4>
            <p class="small">至少需要 1 条已通过人工复核且有证据支撑的主张才能导出 PNG；待复核主张可以预览，但不能导出为最终主内容。</p>
            <div class="audit-card-claim-picker">
              ${renderClaimControls(draft)}
            </div>
          </section>

          <div class="acl-actions">
            <button id="audit-card-export-check" class="button" type="button">导出前检查</button>
            <button id="audit-card-export-png" class="button primary" type="button">导出 PNG</button>
            <a class="button" href="#/audit/${escapeHtml(item.id)}">返回文章审查</a>
            ${draft.auditRunId ? `<a class="button" href="#/runs?run_id=${encodeURIComponent(draft.auditRunId)}">查看文章审查 AI 链路</a>` : ""}
          </div>
        </div>

        <aside class="acl-preview-pane">
          <div class="acl-preview-header">
            <h3>卡片预览</h3>
            <p class="small">来源 URL、来源名称、复核状态和 AI 边界必须始终可见。</p>
          </div>
          <div class="acl-preview-surface">
            <div id="audit-card-preview-region" class="card-preview-region">
              ${renderAuditCardTemplate(draft)}
            </div>
          </div>
          <div class="acl-preview-meta">
            <p class="small">来源：${escapeHtml(draft.sourceName)} · ${escapeHtml(draft.sourceUrl)}</p>
            <p class="small">人工复核：${draft.needsHumanReview !== false ? "需要" : "不需要"}<span class="sr-only">needs_human_review: ${escapeHtml(String(draft.needsHumanReview !== false))}</span></p>
            <p class="small">不是 AI 独立判断真假。证据不足主张不能导出为最终反驳。</p>
          </div>
        </aside>
      </div>
    </section>
  `;
}

/* ── bindings (unchanged logic) ───────── */

function bindAuditCardPage(context, item, initialDraft) {
  let draft = initialDraft;
  const root = context.root;
  const templateSelect = root.querySelector("#audit-card-template-select");
  const titleInput = root.querySelector("#audit-card-title-input");
  const bodyInput = root.querySelector("#audit-card-body-input");
  const preview = root.querySelector("#audit-card-preview-region");
  const message = root.querySelector("#audit-card-message");

  function selectedClaimIds() {
    return [...root.querySelectorAll(".audit-card-claim-checkbox:checked")].map((input) => input.value);
  }

  function updateDraft(patch = {}) {
    draft = {
      ...draft,
      ...patch,
      selectedClaimIds: patch.selectedClaimIds ?? selectedClaimIds(),
      title: patch.title ?? titleInput.value,
      body: patch.body ?? bodyInput.value
    };
    preview.innerHTML = renderAuditCardTemplate(draft);
  }

  function showMessage(text, tone = "warning") {
    message.hidden = false;
    message.className = `notice ${tone}`;
    message.textContent = text;
  }

  templateSelect.addEventListener("change", () => updateDraft({ templateId: templateSelect.value }));
  titleInput.addEventListener("input", () => updateDraft({ title: titleInput.value }));
  bodyInput.addEventListener("input", () => updateDraft({ body: bodyInput.value }));
  root.querySelectorAll(".audit-card-claim-checkbox").forEach((input) => {
    input.addEventListener("change", () => updateDraft({ selectedClaimIds: selectedClaimIds() }));
  });

  root.querySelector("#audit-card-export-check")?.addEventListener("click", () => {
    const validation = validateAuditCardExport(draft);
    if (!validation.valid) {
      showMessage(`导出前检查未通过：${validation.errors.map((error) => error.message).join("；")}`);
      return;
    }
    showMessage("导出前检查通过：PNG 只包含已通过人工复核且有证据支撑的主张，并保留来源提示、人工复核状态和 AI 边界文案。", "");
  });

  root.querySelector("#audit-card-export-png")?.addEventListener("click", async () => {
    const validation = validateAuditCardExport(draft);
    if (!validation.valid) {
      showMessage(`已阻止 PNG 导出：${validation.errors.map((error) => error.message).join("；")}`);
      return;
    }
    const exportDraft = getAuditCardExportDraft(draft);
    try {
      await exportCardDraftToPng(exportDraft);
      showMessage("PNG 已生成。导出图只包含已通过人工复核的主张，并包含来源、复核状态和 AI 边界文案。", "");
    } catch (error) {
      showMessage(`PNG 导出失败：${error?.message ?? "unknown error"}`);
    }
  });
}

/* ── page entry ───────────────────────── */

export function renderAuditCardPage(context, id) {
  const { root, store } = context;
  const item = store.getCase(id);
  if (!item) {
    renderLayout(root, "多点辟谣卡", `<section class="panel" data-view="audit-card"><p>未找到案例。</p></section>`);
    return;
  }

  const auditPayload = store.getArticleAudit(item.id);
  if (!auditPayload?.ok) {
    renderLayout(root, "多点辟谣卡", `
      <section class="panel" data-view="audit-card">
        <p class="notice warning">尚未生成可用文章审查。请先进入文章审查页生成并复核多主张证据矩阵。</p>
        <div class="actions">
          <a class="button primary" href="#/audit/${escapeHtml(item.id)}">进入文章审查</a>
        </div>
      </section>
    `);
    return;
  }

  const reviews = store.getArticleAuditReviews(item.id);
  const draft = {
    ...createAuditCardDraft(item, auditPayload, reviews),
    auditRunId: auditPayload.run_id ?? ""
  };
  renderLayout(root, "多点辟谣卡", renderAuditCardWorkspace(item, draft));
  bindAuditCardPage(context, item, draft);
}
