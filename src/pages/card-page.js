import { renderCaseActions } from "../components/case-actions.js";
import { renderLayout } from "../components/layout.js";
import { createCardDraft, updateCardDraft } from "../core/card-editor-state.js";
import {
  CARD_TEMPLATES,
  getCardTemplate,
  renderCardTemplate
} from "../core/card-templates.js";
import { validateCardExport } from "../core/card-export-guard.js";
import { exportCardDraftToPng } from "../core/card-png-exporter.js";
import { escapeHtml } from "../core/html.js";

function renderTemplateOptions(selectedId) {
  return CARD_TEMPLATES.map((template) => `
    <option value="${escapeHtml(template.id)}" ${template.id === selectedId ? "selected" : ""}>
      ${escapeHtml(template.name)}
    </option>
  `).join("");
}

function renderEvidenceOptions(draft) {
  return draft.evidenceOptions.map((point, index) => `
    <option value="${index}" ${index === draft.evidenceIndex ? "selected" : ""}>
      ${index + 1}. ${escapeHtml(point.claim || point.source_excerpt || "证据点")}
    </option>
  `).join("");
}

function renderTemplateInfo(templateId) {
  const template = getCardTemplate(templateId);
  return `
    <h3>${escapeHtml(template.name)}</h3>
    <p>${escapeHtml(template.description)}</p>
    <p class="meta">必填字段：${template.requiredFields.map(escapeHtml).join(" / ")}</p>
    <ul class="safety-list">
      ${template.safetyNotes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}
    </ul>
  `;
}

function renderExportIssueList(title, items) {
  if (!items.length) return "";
  return `
    <div>
      <h3>${escapeHtml(title)}</h3>
      <ul class="export-check-list">
        ${items.map((item) => `
          <li>
            <strong>${escapeHtml(item.code)}</strong>
            <span>${escapeHtml(item.message)}</span>
          </li>
        `).join("")}
      </ul>
    </div>
  `;
}

function renderExportCheckResult(result, options = {}) {
  const stateClass = result.ok ? "pass" : "fail";
  const stateTitle = options.title ?? (result.ok
    ? "导出前检查通过"
    : "导出前检查未通过");
  const stateCopy = options.message ?? (result.ok
    ? "可以进入下一轮 PNG 导出实现；但检查通过不代表 AI 独立判断真假。"
    : "请先修复以下硬性问题，再导出 PNG。");
  const confirmAction = options.confirmExport
    ? `<button id="confirm-png-export" class="button primary" type="button">确认仍导出</button>`
    : "";

  return `
    <section class="export-check-result ${stateClass}">
      <h3>${escapeHtml(stateTitle)}</h3>
      <p>${escapeHtml(stateCopy)}</p>
      <p class="small">这只是导出前安全检查。来源和复核状态必须随卡片一起导出；待人工复核案例即使能预览，也不应直接发布。</p>
      ${renderExportIssueList("必须修复的问题", result.errors)}
      ${renderExportIssueList("导出前提醒", result.warnings)}
      ${confirmAction}
    </section>
  `;
}

function bindCardEditor(context, draft) {
  let currentDraft = draft;
  let latestRenderedHtml = "";
  const preview = document.querySelector("#card-preview-region");
  const templateInfo = document.querySelector("#card-template-info");
  const templateSelect = document.querySelector("#card-template-select");
  const titleInput = document.querySelector("#card-title-input");
  const bodyInput = document.querySelector("#card-body-input");
  const evidenceSelect = document.querySelector("#card-evidence-select");
  const evidenceInput = document.querySelector("#card-evidence-textarea");
  const exportCheckButton = document.querySelector("#card-export-check-button");
  const exportPngButton = document.querySelector("#card-export-png-button");
  const exportCheckResult = document.querySelector("#card-export-check-result");

  function saveDraft() {
    context.store.setCardDraft(currentDraft.caseId, currentDraft);
  }

  function resetExportCheckResult() {
    exportPngButton.disabled = false;
    exportCheckResult.hidden = true;
    exportCheckResult.innerHTML = "";
  }

  function getExportDraft() {
    return {
      ...currentDraft,
      title: titleInput.value,
      body: bodyInput.value,
      evidenceText: evidenceInput.value
    };
  }

  function renderPreview() {
    latestRenderedHtml = renderCardTemplate(currentDraft);
    preview.innerHTML = latestRenderedHtml;
    templateInfo.innerHTML = renderTemplateInfo(currentDraft.templateId);
  }

  templateSelect.addEventListener("change", () => {
    currentDraft = updateCardDraft(currentDraft, { templateId: templateSelect.value });
    saveDraft();
    resetExportCheckResult();
    renderPreview();
  });

  titleInput.addEventListener("input", () => {
    currentDraft = updateCardDraft(currentDraft, { title: titleInput.value });
    saveDraft();
    resetExportCheckResult();
    renderPreview();
  });

  bodyInput.addEventListener("input", () => {
    currentDraft = updateCardDraft(currentDraft, { body: bodyInput.value });
    saveDraft();
    resetExportCheckResult();
    renderPreview();
  });

  evidenceSelect.addEventListener("change", () => {
    currentDraft = updateCardDraft(currentDraft, { evidenceIndex: evidenceSelect.value });
    evidenceInput.value = currentDraft.evidenceText;
    saveDraft();
    resetExportCheckResult();
    renderPreview();
  });

  evidenceInput.addEventListener("input", () => {
    currentDraft = updateCardDraft(currentDraft, { evidenceText: evidenceInput.value });
    saveDraft();
    resetExportCheckResult();
    renderPreview();
  });

  exportCheckButton.addEventListener("click", () => {
    const exportDraft = getExportDraft();
    const result = validateCardExport(exportDraft, latestRenderedHtml || renderCardTemplate(exportDraft));
    exportCheckResult.hidden = false;
    exportCheckResult.innerHTML = renderExportCheckResult(result);
    exportPngButton.disabled = !result.ok;
  });

  async function exportCurrentPng(ignoreWarnings = false) {
    const exportDraft = getExportDraft();
    const renderedHtml = latestRenderedHtml || renderCardTemplate(exportDraft);
    const result = validateCardExport(exportDraft, renderedHtml);
    exportCheckResult.hidden = false;

    if (!result.ok) {
      exportPngButton.disabled = true;
      exportCheckResult.innerHTML = renderExportCheckResult(result, {
        title: "PNG 导出已阻止",
        message: "当前卡片存在硬性问题，未生成 PNG。请修复后重新导出。"
      });
      return;
    }

    if (result.warnings.length && !ignoreWarnings) {
      exportCheckResult.innerHTML = renderExportCheckResult(result, {
        title: "导出前需要确认",
        message: "当前卡片只有提醒项，没有硬性错误。待人工复核或证据不足内容导出前必须人工确认。",
        confirmExport: true
      });
      return;
    }

    try {
      await exportCardDraftToPng(exportDraft);
      exportCheckResult.innerHTML = renderExportCheckResult(result, {
        title: "PNG 已生成",
        message: "PNG 已生成，导出图包含来源提示、复核状态和 AI 边界文案。导出成功不代表 AI 独立判断真假。"
      });
    } catch (error) {
      exportCheckResult.innerHTML = renderExportCheckResult({
        ok: false,
        errors: [{
          code: "png_export_failed",
          message: error?.message || "PNG 导出失败，请检查浏览器 Canvas 支持。",
          severity: "error"
        }],
        warnings: result.warnings
      }, {
        title: "PNG 导出失败",
        message: "未生成 PNG 文件。"
      });
    }
  }

  exportPngButton.addEventListener("click", () => {
    exportCurrentPng(false);
  });

  exportCheckResult.addEventListener("click", (event) => {
    if (event.target?.id === "confirm-png-export") {
      exportCurrentPng(true);
    }
  });

  saveDraft();
  renderPreview();
}

export function renderCardPage({ root, store }, id) {
  const item = store.getCase(id);
  if (!item) {
    renderLayout(root, "可视化卡片预览", `
      <section class="panel" data-view="card">
        <p class="notice warning">未找到案例。</p>
        <p class="small">请返回案例列表，选择一个可追溯来源的案例后再生成卡片。</p>
        <div class="actions">
          <a class="button" href="#/">返回案例列表</a>
        </div>
      </section>
    `);
    return;
  }

  const draft = createCardDraft(item, store.getCardDraft(item.id));
  const body = `
    <section class="card-workbench" data-view="card">
      <article class="panel card-editor-panel">
        <p class="notice warning page-intro">卡片是基于来源材料的结构化转译，不是 AI 独立判断真假。编辑只影响当前页面预览，发布前仍需看来源证据和人工复核状态。</p>
        <p class="small">编辑内容已保存在当前浏览器会话中，刷新后会丢失。</p>
        <label>模板选择
          <select id="card-template-select" class="card-template-select" name="templateId">
            ${renderTemplateOptions(draft.templateId)}
          </select>
        </label>
        <label>卡片标题
          <input id="card-title-input" class="card-title-input" name="title" value="${escapeHtml(draft.title)}">
        </label>
        <label>卡片正文
          <textarea id="card-body-input" class="card-body-input" name="body">${escapeHtml(draft.body)}</textarea>
        </label>
        <label>关键证据选择
          <select id="card-evidence-select" class="card-evidence-select" name="evidenceIndex">
            ${renderEvidenceOptions(draft)}
          </select>
        </label>
        <label>关键证据编辑
          <textarea id="card-evidence-textarea" class="card-evidence-textarea" name="evidenceText">${escapeHtml(draft.evidenceText)}</textarea>
        </label>
        <div id="card-template-info" class="template-card-info"></div>
        <div class="export-guard-panel">
          <div class="actions">
            <button id="card-export-check-button" class="button primary" type="button">导出前检查</button>
            <button id="card-export-png-button" class="button" type="button">导出 PNG</button>
          </div>
          <div id="card-export-check-result" class="export-check-result-shell" hidden></div>
        </div>
      </article>
      <aside class="card-preview-shell">
        <div class="preview-toolbar">
          <h2>实时卡片预览</h2>
          <p class="small">来源提示、needs_human_review 和原始说法标签始终保留。</p>
        </div>
        <div id="card-preview-region" class="card-preview-region"></div>
      </aside>
    </section>
  `;

  renderLayout(root, "可视化卡片预览", body, renderCaseActions(item));
  bindCardEditor({ root, store }, draft);
}
