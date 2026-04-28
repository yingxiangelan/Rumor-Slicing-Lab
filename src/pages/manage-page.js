import { renderLayout } from "../components/layout.js";
import { postJson, readApiJson } from "../core/api-client.js";
import { buildImportedCase } from "../core/case-builder.js";
import { evaluateCaseQuality } from "../core/case-quality.js";
import { escapeHtml } from "../core/html.js";
import { mergeSliceResultIntoCase } from "../core/slice-merge.js";

const allowedMultimodalImageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxMultimodalImageBytes = 5 * 1024 * 1024;

function showMessage(element, message, tone = "warning") {
  if (!element) return;
  element.hidden = false;
  element.className = `notice ${tone}`;
  element.textContent = message;
}

function summarizeValidation(validation = {}) {
  const validLabel = validation.valid ? "valid" : "invalid";
  const errors = Array.isArray(validation.errors) ? validation.errors.length : 0;
  const warnings = Array.isArray(validation.warnings) ? validation.warnings.length : 0;
  return `validation: ${validLabel} / errors: ${errors} / warnings: ${warnings}`;
}

function renderSliceSummary(payload) {
  if (!payload) return "";

  const provider = payload.provider ?? "unknown";
  const model = payload.model ?? "unknown";
  const validation = summarizeValidation(payload.validation);
  const errorMessage = payload.error?.message ?? payload.error?.code ?? "";
  const skippedReason = payload.result?.status === "skipped"
    ? payload.result.reason ?? "未提供跳过原因"
    : "";

  return `
    <section class="panel compact-panel">
      <h3>AI 切片调用摘要</h3>
      <div class="tag-row">
        <span class="tag">provider: ${escapeHtml(provider)}</span>
        <span class="tag">model: ${escapeHtml(model)}</span>
        <span class="tag ${payload.validation?.valid ? "" : "coral"}">${escapeHtml(validation)}</span>
      </div>
      ${errorMessage ? `<p class="notice warning">${escapeHtml(errorMessage)}</p>` : ""}
      ${skippedReason ? `<p class="notice warning">skipped：${escapeHtml(skippedReason)}</p>` : ""}
      <p class="small">LLM 切片只是结构化草稿，不是 AI 独立判断真假；生成内容仍需进入人工校验。</p>
    </section>
  `;
}

function renderCaseQualityPanel(caseItem = {}) {
  const quality = evaluateCaseQuality(caseItem);
  return `
    <section class="result-block case-quality-panel">
      <h4>数据质量检查</h4>
      <div class="case-quality-grid">
        <span class="quality-pill ${quality.sourceCompleteness.complete ? "" : "muted"}">来源完整：${quality.sourceCompleteness.complete ? "是" : "否"}</span>
        <span class="quality-pill ${quality.hasTraceableEvidence ? "" : "muted"}">证据可追溯：${quality.hasTraceableEvidence ? "是" : "否"}</span>
        <span class="quality-pill ${quality.hasArticleAudit ? "" : "muted"}">已审查：${quality.hasArticleAudit ? "是" : "否"}</span>
        <span class="quality-pill ${quality.hasExportableCard ? "" : "muted"}">可导出卡片：${quality.hasExportableCard ? "是" : "否"}</span>
      </div>
      ${quality.blockers.length ? `
        <ul class="blocker-list">
          ${quality.blockers.map((blocker) => `<li>${escapeHtml(blocker)}</li>`).join("")}
        </ul>
      ` : `<p class="small">当前导入草稿没有明显数据质量阻塞，但仍需人工复核。</p>`}
    </section>
  `;
}

function renderUrlPreview(source, caseDraft, slicePayload = null) {
  return `
    <article class="panel">
      <div class="tag-row">
        <span class="tag amber">source_status: ${escapeHtml(caseDraft.source_status)}</span>
        <span class="tag coral">needs_human_review: ${escapeHtml(caseDraft.needs_human_review)}</span>
        <span class="tag">parser: ${escapeHtml(source.parser)}</span>
        <span class="tag amber">confidence: ${escapeHtml(source.confidence)}</span>
      </div>
      <h3>${escapeHtml(source.title)}</h3>
      <p class="meta">来源：${escapeHtml(source.source_name)} · ${escapeHtml(source.published_at || "待人工确认")}</p>
      <p class="meta">URL：${escapeHtml(source.url)}</p>
      <p>${escapeHtml(source.excerpt || "暂无摘要。")}</p>
      ${source.warnings?.length ? `
        <ul class="check-list">
          ${source.warnings.map((warning) => `<li>${escapeHtml(warning.message)}</li>`).join("")}
        </ul>
      ` : ""}
      <p class="notice warning">URL 解析结果需要人工复核，不是 AI 独立判断真假，也不会自动标记为已核验真实来源。</p>
      ${renderCaseQualityPanel(caseDraft)}
      ${renderSliceSummary(slicePayload)}
    </article>
  `;
}

function addCaseOnce(store, caseItem) {
  const existing = store.getCase(caseItem.id);
  if (existing?.id === caseItem.id) return;
  store.addCase(caseItem);
}

async function requestSlice(caseItem) {
  return postJson("/api/slice", { case: caseItem }, "Slice API");
}

function formatBytes(value = 0) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function renderCapabilityStatus(payload = {}) {
  const capabilities = payload.capabilities ?? {};
  const recommendedNextStep = payload.recommended_next_step ?? capabilities.recommended_next_step ?? "";
  const imageUnsupported = capabilities.image_error_code === "image_payload_unsupported" ||
    capabilities.image_input === "unsupported" ||
    payload.error?.code === "image_payload_unsupported";
  const errorHtml = payload.error ? `
      <p class="notice warning page-intro">
      <strong>error.code:</strong> ${escapeHtml(payload.error.code ?? "unknown")}
      <br>
      <strong>error.message:</strong> ${escapeHtml(payload.error.message ?? "")}
    </p>
  ` : "";

  return `
    <div class="multimodal-status-grid">
      <span class="tag ${payload.ok === false ? "coral" : ""}">ok: ${escapeHtml(String(payload.ok ?? "unknown"))}</span>
      <span class="tag">provider: ${escapeHtml(payload.provider ?? "unknown")}</span>
      <span class="tag">model: ${escapeHtml(payload.model ?? "unknown")}</span>
      <span class="tag">has_api_key: ${escapeHtml(String(payload.has_api_key ?? false))}</span>
      <span class="tag">models_endpoint: ${escapeHtml(capabilities.models_endpoint ?? "unknown")}</span>
      <span class="tag ${capabilities.model_available ? "" : "amber"}">model_available: ${escapeHtml(String(capabilities.model_available ?? "unknown"))}</span>
      <span class="tag">text_chat: ${escapeHtml(capabilities.text_chat ?? "unknown")}</span>
      <span class="tag ${capabilities.image_input === "unsupported" ? "coral" : ""}">image_input: ${escapeHtml(capabilities.image_input ?? "unknown")}</span>
      ${capabilities.image_error_code ? `<span class="tag coral">image_error_code: ${escapeHtml(capabilities.image_error_code)}</span>` : ""}
      ${recommendedNextStep ? `<span class="tag amber">recommended_next_step: ${escapeHtml(recommendedNextStep)}</span>` : ""}
    </div>
    ${errorHtml}
    ${imageUnsupported ? `
      <p class="notice warning">当前代理文本可用，但图片 payload 不兼容。请改用手动 OCR 文本输入、URL 导入，或切换官方 Gemini provider；在图片输入未验证前，不生成卡片或 verified 案例。</p>
    ` : ""}
  `;
}

function renderArrayItems(items = [], fallback = "无") {
  if (!Array.isArray(items) || !items.length) {
    return `<p class="small">${escapeHtml(fallback)}</p>`;
  }

  return `
    <ul class="check-list">
      ${items.map((item) => `<li>${escapeHtml(typeof item === "string" ? item : JSON.stringify(item))}</li>`).join("")}
    </ul>
  `;
}

function renderGroundingNotes(notes = []) {
  if (!Array.isArray(notes) || !notes.length) {
    return `<p class="small">暂无 grounding_notes。</p>`;
  }

  return `
    <ul class="check-list">
      ${notes.map((note) => `
        <li>
          <strong>${escapeHtml(note.grounded_in ?? "unknown")}</strong>
          ${note.grounded_in === "model_inference" ? `<span class="tag amber">AI 推测分析</span>` : ""}
          <p>${escapeHtml(note.statement ?? "")}</p>
          <p class="small">is_supported: ${escapeHtml(String(note.is_supported ?? false))}</p>
        </li>
      `).join("")}
    </ul>
  `;
}

function renderOcrContext(context = {}) {
  const ocrText = String(context.ocr_text ?? "").trim();
  if (!ocrText) {
    return `<p class="small">未提供 OCR/用户输入文本。</p>`;
  }

  return `
    <p>${escapeHtml(ocrText)}</p>
    <p class="small">OCR/用户输入文本只是待核对材料，不能当作权威结论。</p>
  `;
}

function renderMultimodalPayload(payload = {}, context = {}) {
  if (!payload.ok) {
    const code = payload.error?.code ?? "provider_error";
    const message = payload.error?.message ?? code;
    const unsupported = code === "image_payload_unsupported";

    return `
      <article class="panel compact-panel">
        <div class="tag-row">
          <span class="tag coral">status: failed</span>
          <span class="tag">provider: ${escapeHtml(payload.provider ?? "unknown")}</span>
          <span class="tag">model: ${escapeHtml(payload.model ?? "unknown")}</span>
          <span class="tag coral">error: ${escapeHtml(code)}</span>
        </div>
        <p class="notice warning">${unsupported ? "图片输入暂不可用 / Image input is currently unavailable. " : ""}${escapeHtml(message)}</p>
        ${unsupported ? `<p class="small">当前代理不支持 image_url 图片 payload。文本 chat 可用不等于图片输入可用；请继续使用 URL 导入和普通 LLM 切片，或后续改用代理支持的图片格式。</p>` : ""}
        <p class="small">该失败结果不会生成卡片、不会加入 verified 案例，也不会把图片/OCR 当作权威来源。</p>
      </article>
    `;
  }

  const result = payload.result ?? {};
  const sufficiency = result.evidence_sufficiency ?? {};

  return `
    <article class="panel multimodal-result-card">
      <div class="tag-row">
        <span class="tag">provider: ${escapeHtml(payload.provider ?? "unknown")}</span>
        <span class="tag">model: ${escapeHtml(payload.model ?? "unknown")}</span>
        <span class="tag">validation: ${escapeHtml(payload.validation?.valid ? "valid" : "invalid")}</span>
        <span class="tag coral">needs_human_review: ${escapeHtml(String(result.needs_human_review ?? true))}</span>
      </div>
      <p class="notice warning">图片/OCR 只能作为待核对材料。该多模态结果不是 AI 独立判断真假，也不会自动生成可发布卡片。</p>
      <div class="multimodal-result-grid">
        <section class="result-block">
          <h4>evidence_sufficiency</h4>
          <p><strong>level:</strong> ${escapeHtml(sufficiency.level ?? "unknown")}</p>
          <p>${escapeHtml(sufficiency.reason ?? "")}</p>
          <p class="small">allowed: ${escapeHtml((sufficiency.allowed_output_scope ?? []).join(", ") || "无")}</p>
          <p class="small">blocked: ${escapeHtml((sufficiency.blocked_output_scope ?? []).join(", ") || "无")}</p>
        </section>
        <section class="result-block">
          <h4>图片可见内容 / visible_text</h4>
          ${renderArrayItems(result.visible_text)}
        </section>
        <section class="result-block">
          <h4>主要说法 / main_claims</h4>
          ${renderArrayItems(result.main_claims)}
        </section>
        <section class="result-block">
          <h4>OCR/用户输入待核对文本 / ocr_text</h4>
          ${renderOcrContext(context)}
        </section>
        <section class="result-block">
          <h4>传播话术</h4>
          ${renderArrayItems(result.persuasion_tactics)}
        </section>
        <section class="result-block">
          <h4>权威来源上下文 / authoritative source context</h4>
          ${renderGroundingNotes(result.grounding_notes)}
        </section>
        <section class="result-block">
          <h4>confidence_notes</h4>
          <p>${escapeHtml(result.confidence_notes ?? "")}</p>
        </section>
      </div>
    </article>
  `;
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const dataUrl = String(reader.result ?? "");
      resolve(dataUrl.includes(",") ? dataUrl.split(",").pop() : dataUrl);
    });
    reader.addEventListener("error", () => reject(reader.error ?? new Error("Image read failed.")));
    reader.readAsDataURL(file);
  });
}

function getMultimodalContext(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  return {
    source_name: String(values.source_name ?? "").trim(),
    source_url: String(values.source_url ?? "").trim(),
    published_at: String(values.published_at ?? "").trim(),
    title: String(values.title ?? "").trim(),
    article_excerpt: String(values.article_excerpt ?? "").trim(),
    ocr_text: String(values.ocr_text ?? "").trim()
  };
}

function bindMultimodalAnalysis() {
  const configTarget = document.querySelector("#multimodal-config-status");
  const diagnosticsButton = document.querySelector("#run-multimodal-diagnostics");
  const diagnosticsTarget = document.querySelector("#multimodal-diagnostics-result");
  const form = document.querySelector("#multimodal-analysis-form");
  const fileInput = document.querySelector("#multimodal-image-file");
  const fileInfo = document.querySelector("#multimodal-file-info");
  const message = document.querySelector("#multimodal-message");
  const resultTarget = document.querySelector("#multimodal-result");

  if (!configTarget || !diagnosticsButton || !diagnosticsTarget || !form || !fileInput || !fileInfo || !message || !resultTarget) return;

  async function loadConfig() {
    try {
      const response = await fetch("/api/multimodal/config");
      const payload = await readApiJson(response, "/api/multimodal/config");
      configTarget.innerHTML = renderCapabilityStatus(payload);
    } catch (error) {
      configTarget.innerHTML = `<p class="notice warning">无法读取多模态配置：${escapeHtml(error?.message ?? "unknown error")}</p>`;
    }
  }

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    resultTarget.innerHTML = "";
    if (!file) {
      fileInfo.textContent = "未选择图片。";
      return;
    }

    fileInfo.textContent = `文件：${file.name} / ${file.type || "unknown"} / ${formatBytes(file.size)}`;
    if (!allowedMultimodalImageTypes.has(file.type)) {
      showMessage(message, "仅支持 image/png、image/jpeg、image/webp。", "warning");
      return;
    }
    if (file.size > maxMultimodalImageBytes) {
      showMessage(message, "图片不能超过 5MB。", "warning");
    }
  });

  diagnosticsButton.addEventListener("click", async () => {
    diagnosticsButton.disabled = true;
    diagnosticsTarget.innerHTML = `<p class="notice">正在运行多模态 diagnostics。该检查不会上传用户选择的图片。</p>`;
    try {
      const response = await fetch("/api/multimodal/diagnostics", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({})
      });
      const payload = await readApiJson(response, "/api/multimodal/diagnostics");
      diagnosticsTarget.innerHTML = renderCapabilityStatus(payload);
    } catch (error) {
      diagnosticsTarget.innerHTML = `<p class="notice warning">diagnostics 失败：${escapeHtml(error?.message ?? "unknown error")}</p>`;
    } finally {
      diagnosticsButton.disabled = false;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = fileInput.files?.[0];
    resultTarget.innerHTML = "";

    if (!file) {
      showMessage(message, "请先选择一张图片或截图。", "warning");
      return;
    }
    if (!allowedMultimodalImageTypes.has(file.type)) {
      showMessage(message, "仅支持 image/png、image/jpeg、image/webp。", "warning");
      return;
    }
    if (file.size > maxMultimodalImageBytes) {
      showMessage(message, "图片不能超过 5MB。", "warning");
      return;
    }

    showMessage(message, "正在分析图片。base64 原图只作为本次请求发送，不会写入本地案例库或 runtime state。", "");

    try {
      const context = getMultimodalContext(form);
      const imageBase64 = await readFileAsBase64(file);
      const response = await fetch("/api/multimodal/analyze-image", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          image: {
            mime_type: file.type,
            data_base64: imageBase64
          },
          context
        })
      });
      const payload = await readApiJson(response, "/api/multimodal/analyze-image");
      resultTarget.innerHTML = renderMultimodalPayload(payload, context);
      if (payload.ok) {
        showMessage(message, "图片分析完成。结果仍需人工复核，不会自动生成卡片或 verified 案例。", "");
      } else if (payload.error?.code === "image_payload_unsupported") {
        showMessage(message, "图片输入暂不可用：当前代理不支持 image_url 图片 payload。", "warning");
      } else {
        showMessage(message, `图片分析失败：${payload.error?.message ?? payload.error?.code ?? "unknown error"}`, "warning");
      }
    } catch (error) {
      showMessage(message, `图片分析失败：${error?.message ?? "unknown error"}`, "warning");
    }
  });

  loadConfig();
}

function normalizePendingReviewCase(caseDraft = {}) {
  return {
    ...caseDraft,
    source_status: "pending_review",
    needs_human_review: true,
    review: {
      ...(caseDraft.review ?? {}),
      status: "pending"
    }
  };
}

function renderBatchUrlResults(payload = {}) {
  const results = Array.isArray(payload.results) ? payload.results : [];
  if (!results.length) {
    return `<p class="small">暂无批量解析结果。</p>`;
  }

  const summary = `共输入 ${payload.total_input ?? results.length} 条，去重后 ${payload.unique_input ?? results.length} 条，本次处理 ${results.length} 条${payload.truncated ? "，已按最多 10 条截断" : ""}。`;

  return `
    <article class="panel compact-panel">
      <div class="tag-row">
        <span class="tag">batch import</span>
        <span class="tag">limit: ${escapeHtml(String(payload.limit ?? 10))}</span>
        <span class="tag">duplicates skipped: ${escapeHtml(String(payload.skipped_duplicates ?? 0))}</span>
        <span class="tag ${payload.truncated ? "amber" : ""}">truncated: ${escapeHtml(String(payload.truncated ?? false))}</span>
      </div>
      <p class="small">${escapeHtml(summary)}</p>
      <div class="batch-url-result-list">
        ${results.map((item) => {
          const source = item.source ?? {};
          const caseDraft = item.case_draft ?? {};
          const error = item.error ?? {};
          return `
            <section class="result-block">
              <div class="tag-row">
                <span class="tag ${item.ok ? "" : "coral"}">status: ${item.ok ? "success" : "failed"}</span>
                ${item.ok ? `
                  <span class="tag">source_status: ${escapeHtml(caseDraft.source_status ?? "pending_review")}</span>
                  <span class="tag coral">needs_human_review: ${escapeHtml(String(caseDraft.needs_human_review ?? true))}</span>
                ` : ""}
              </div>
              <p class="meta">input_url: ${escapeHtml(item.input_url ?? "")}</p>
              ${item.ok ? `
                <h4>${escapeHtml(source.title ?? caseDraft.title ?? "URL 导入待复核案例")}</h4>
                <p class="meta">来源：${escapeHtml(source.source_name ?? caseDraft.source_name ?? "待人工确认")} / ${escapeHtml(source.published_at ?? caseDraft.published_at ?? "待人工确认")}</p>
                <p>${escapeHtml(source.excerpt ?? caseDraft.card_body ?? "暂无摘要。")}</p>
                ${renderCaseQualityPanel(caseDraft)}
                <button class="button add-batch-url-case" type="button" data-case-id="${escapeHtml(caseDraft.id ?? "")}">加入案例库</button>
              ` : `
                <p class="notice warning">
                  <strong>${escapeHtml(error.code ?? "import_failed")}</strong>
                  <br>
                  ${escapeHtml(error.message ?? "URL 解析失败。")}
                </p>
              `}
            </section>
          `;
        }).join("")}
      </div>
      <p class="notice warning">批量 URL 导入只是整理人工提供的权威来源列表，不是全网爬虫；成功项仍为 pending_review，不能自动标记为 verified。</p>
    </article>
  `;
}

function bindBatchUrlImport({ store }) {
  const form = document.querySelector("#batch-url-import-form");
  const input = document.querySelector("#batch-url-import-input");
  const message = document.querySelector("#batch-url-import-message");
  const resultsTarget = document.querySelector("#batch-url-results");
  const addAllButton = document.querySelector("#add-batch-success-cases");
  let latestPayload = null;

  if (!form || !input || !message || !resultsTarget || !addAllButton) return;

  function successfulDrafts() {
    return (latestPayload?.results ?? [])
      .filter((item) => item.ok && item.case_draft)
      .map((item) => normalizePendingReviewCase(item.case_draft));
  }

  function addDraft(caseDraft) {
    addCaseOnce(store, normalizePendingReviewCase(caseDraft));
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const urls = input.value
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);

    latestPayload = null;
    addAllButton.hidden = true;
    addAllButton.disabled = false;
    resultsTarget.innerHTML = "";

    if (!urls.length) {
      showMessage(message, "请至少输入一条权威来源 URL。", "warning");
      return;
    }

    showMessage(message, "正在逐条解析 URL。每批最多处理 10 条，重复 URL 会自动去重。", "");

    try {
      const payload = await postJson("/api/import-urls", { urls }, "Batch URL import API");
      latestPayload = payload;

      if (!payload.ok) {
        showMessage(message, `批量解析失败：${payload.error?.message ?? payload.error?.code ?? "未知错误"}`, "warning");
        return;
      }

      resultsTarget.innerHTML = renderBatchUrlResults(payload);
      const hasSuccessfulDrafts = successfulDrafts().length > 0;
      addAllButton.hidden = !hasSuccessfulDrafts;
      addAllButton.disabled = false;
      showMessage(message, "批量解析完成。失败项会保留错误原因，成功项可加入本地案例库并持久化。", "");
    } catch (error) {
      showMessage(message, `批量解析失败：${error?.message ?? "网络或服务异常"}`, "warning");
    }
  });

  resultsTarget.addEventListener("click", (event) => {
    const button = event.target?.closest?.(".add-batch-url-case");
    if (!button) return;

    const caseId = button.dataset.caseId ?? "";
    const match = (latestPayload?.results ?? [])
      .find((item) => item.ok && item.case_draft?.id === caseId);
    if (!match?.case_draft) return;

    addDraft(match.case_draft);
    button.disabled = true;
    button.textContent = "已加入案例库";
    showMessage(message, "该成功项已加入本地案例库，仍需人工复核。", "");
  });

  addAllButton.addEventListener("click", () => {
    const drafts = successfulDrafts();
    if (!drafts.length) {
      showMessage(message, "当前没有可加入的成功解析项。", "warning");
      return;
    }

    for (const draft of drafts) {
      addDraft(draft);
    }
    addAllButton.disabled = true;
    showMessage(message, `已加入 ${drafts.length} 条成功解析案例。新增案例均为 pending_review，仍需人工复核。`, "");
  });
}

function bindManualImportForm({ store, route }) {
  const form = document.querySelector("#case-import-form");
  const message = document.querySelector("#manage-message");

  if (!form || !message) return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    const result = buildImportedCase(values);

    if (!result.ok) {
      showMessage(message, `无法导入：${result.errors.join("；")}`, "warning");
      return;
    }

    store.addCase(result.caseItem);
    showMessage(message, "已导入本地待复核案例，正在进入详情页。", "");
    window.location.hash = `#/case/${result.caseItem.id}`;
    route();
  });
}

function bindUrlImport({ store, route }) {
  const form = document.querySelector("#url-import-form");
  const input = document.querySelector("#url-import-input");
  const message = document.querySelector("#url-import-message");
  const preview = document.querySelector("#url-import-preview");
  const addButton = document.querySelector("#add-url-case");
  const generateButton = document.querySelector("#generate-url-slice");
  let pendingSource = null;
  let pendingCaseDraft = null;

  if (!form || !input || !message || !preview || !addButton || !generateButton) return;

  function resetUrlResult() {
    pendingSource = null;
    pendingCaseDraft = null;
    addButton.hidden = true;
    generateButton.hidden = true;
    preview.innerHTML = "";
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const url = input.value.trim();
    resetUrlResult();

    if (!url) {
      showMessage(message, "请输入要解析的权威辟谣文章 URL。", "warning");
      return;
    }

    showMessage(message, "正在解析 URL。后端只会抓取 allowlist 域名，解析结果默认待人工复核。", "");

    try {
      const payload = await postJson("/api/import-url", { url }, "URL import API");

      if (!payload.ok) {
        showMessage(message, `解析失败：${payload.error?.message ?? payload.error?.code ?? "未知错误"}`, "warning");
        return;
      }

      pendingSource = payload.source;
      pendingCaseDraft = payload.case_draft;
      preview.innerHTML = renderUrlPreview(payload.source, payload.case_draft);
      addButton.hidden = false;
      generateButton.hidden = false;
      showMessage(message, "解析完成。请核对标题、来源、发布时间和正文摘要后，再加入本地案例库或生成 AI 切片草稿。", "");
    } catch (error) {
      showMessage(message, `解析失败：${error?.message ?? "网络或服务异常"}`, "warning");
    }
  });

  addButton.addEventListener("click", () => {
    if (!pendingCaseDraft) {
      showMessage(message, "请先解析 URL。", "warning");
      return;
    }

    addCaseOnce(store, pendingCaseDraft);
    showMessage(message, "URL 导入案例已加入本地案例库，正在进入详情页。", "");
    window.location.hash = `#/case/${pendingCaseDraft.id}`;
    route();
  });

  generateButton.addEventListener("click", async () => {
    if (!pendingCaseDraft || !pendingSource) {
      showMessage(message, "请先解析 URL。", "warning");
      return;
    }

    addCaseOnce(store, pendingCaseDraft);
    showMessage(message, "已加入案例库，正在调用 /api/slice 生成 AI 切片草稿。", "");
    generateButton.disabled = true;

    try {
      const slicePayload = await requestSlice(pendingCaseDraft);
      store.setSliceRun(pendingCaseDraft.id, slicePayload);
      preview.innerHTML = renderUrlPreview(pendingSource, pendingCaseDraft, slicePayload);

      if (!slicePayload.ok || slicePayload.validation?.valid !== true) {
        showMessage(message, "已加入案例库，但 AI 切片失败，请稍后在切片页重试。", "warning");
        return;
      }

      const mergedCase = mergeSliceResultIntoCase(pendingCaseDraft, slicePayload);
      store.updateCase(pendingCaseDraft.id, () => mergedCase);
      pendingCaseDraft = mergedCase;

      if (slicePayload.result?.status === "skipped") {
        showMessage(message, "AI 返回 skipped，已保留待复核案例和跳过原因，未合并结构化字段。", "warning");
      } else {
        showMessage(message, "AI 切片草稿已生成。该结果仍需人工校验，正在进入切片页。", "");
      }

      window.location.hash = `#/slice/${mergedCase.id}`;
      route();
    } catch (error) {
      showMessage(message, `已加入案例库，但 AI 切片失败，请稍后在切片页重试。错误：${error?.message ?? "未知错误"}`, "warning");
    } finally {
      generateButton.disabled = false;
    }
  });
}

export function renderManagePage(context) {
  const body = `
    <div data-view="manage">
      <p class="notice warning">本页只做当前浏览器会话内的本地导入，不写入数据库。导入内容默认待人工复核，不能标记为已核验真实来源。</p>
      <p id="manage-message" class="notice warning" hidden></p>

      <section class="panel">
        <h3>URL 导入</h3>
        <p class="small">仅支持指定权威来源域名。URL 解析结果只是待复核来源材料，不是 AI 独立判断真假。</p>
        <form id="url-import-form" class="form-grid">
          <label class="full">权威辟谣文章 URL
            <input id="url-import-input" name="url" type="url" placeholder="https://www.piyao.org.cn/..." aria-label="权威辟谣文章 URL">
          </label>
        </form>
        <div class="actions">
          <button class="button primary" form="url-import-form" type="submit">解析 URL</button>
          <button id="add-url-case" class="button" type="button" hidden>加入本地案例库</button>
          <button id="generate-url-slice" class="button" type="button" hidden>加入并生成 AI 切片</button>
        </div>
        <p id="url-import-message" class="notice warning" hidden></p>
        <div id="url-import-preview"></div>
      </section>

      <section class="panel">
        <h3>批量 URL 导入</h3>
        <p class="small">用于人工提供的权威辟谣 URL 列表逐条整理；每批最多 10 条，重复 URL 会去重，不会自动调用 LLM，不会自动生成卡片。</p>
        <form id="batch-url-import-form" class="form-grid">
          <label class="full">多行权威辟谣 URL
            <textarea id="batch-url-import-input" name="urls" placeholder="https://www.piyao.org.cn/...\nhttps://www.piyao.org.cn/..." aria-label="多行权威辟谣 URL"></textarea>
          </label>
        </form>
        <div class="actions">
          <button class="button primary" form="batch-url-import-form" type="submit">批量解析 URL</button>
          <button id="add-batch-success-cases" class="button" type="button" hidden>加入全部成功项</button>
        </div>
        <p id="batch-url-import-message" class="notice warning" hidden></p>
        <div id="batch-url-results"></div>
      </section>

      <section class="panel multimodal-panel">
        <h3>多模态诊断 + 图片材料分析</h3>
        <p class="small">图片、截图和 OCR 文本只作为待核对材料。此区块用于查看模型能力边界和提取可见信息，不会生成卡片，不会加入 verified 案例。</p>
        <div id="multimodal-config-status" class="multimodal-status-shell">
          <p class="small">正在读取多模态 provider 配置...</p>
        </div>
        <div class="actions">
          <button id="run-multimodal-diagnostics" class="button" type="button">运行 diagnostics</button>
        </div>
        <div id="multimodal-diagnostics-result" class="multimodal-diagnostics-result"></div>

        <form id="multimodal-analysis-form" class="form-grid">
          <label class="full">图片或截图
            <input id="multimodal-image-file" name="image_file" type="file" accept="image/png,image/jpeg,image/webp" aria-label="图片或截图">
          </label>
          <p id="multimodal-file-info" class="small full">未选择图片。支持 image/png、image/jpeg、image/webp，最大 5MB。</p>
          <label>source_name
            <input name="source_name" placeholder="可选：权威来源名称">
          </label>
          <label>source_url
            <input name="source_url" placeholder="可选：https://...">
          </label>
          <label>published_at
            <input name="published_at" placeholder="YYYY-MM-DD">
          </label>
          <label>title
            <input name="title" placeholder="可选：来源标题">
          </label>
          <label class="full">article_excerpt
            <textarea name="article_excerpt" placeholder="可选：已导入权威来源正文片段。没有权威来源时，模型只能提取图片可见内容和传播话术。"></textarea>
          </label>
          <label class="full">ocr_text
            <textarea name="ocr_text" placeholder="可选：用户输入 OCR 待核对文本。OCR/图片内容不能当作权威结论。"></textarea>
          </label>
        </form>
        <div class="actions">
          <button class="button primary" form="multimodal-analysis-form" type="submit">分析图片材料</button>
        </div>
        <p id="multimodal-message" class="notice warning" hidden></p>
        <div id="multimodal-result"></div>
      </section>

      <section class="panel">
        <h3>手动录入</h3>
        <form id="case-import-form" class="form-grid">
          <label>来源 URL
            <input name="source_url" placeholder="https://..." aria-label="来源 URL">
          </label>
          <label>来源名称
            <input name="source_name" placeholder="权威平台或机构名称" aria-label="来源名称">
          </label>
          <label>发布时间
            <input name="published_at" placeholder="YYYY-MM-DD" aria-label="发布时间">
          </label>
          <label>分类
            <select name="category" aria-label="分类">
              <option value="health">健康伪科学</option>
              <option value="food_safety">食品安全</option>
              <option value="disaster_prevention">防灾避险</option>
              <option value="science">科学常识</option>
              <option value="consumer_scam">消费骗局</option>
              <option value="other">其他</option>
            </select>
          </label>
          <label class="full">原文标题
            <input name="title" placeholder="原文标题" aria-label="原文标题">
          </label>
          <label class="full">原始正文
            <textarea name="raw_text" placeholder="粘贴权威辟谣原文或课堂演示材料，AI 只做结构化转译"></textarea>
          </label>
          <label class="full">OCR 待核对文本
            <textarea name="ocr_text" placeholder="图片识别文字会先作为待核对材料，不能直接作为权威结论"></textarea>
          </label>
          <label class="full">谣言主张
            <input name="rumor_claim" placeholder="被反驳或待核对的原始说法">
          </label>
          <label class="full">正确说法或来源中的正确表述
            <input name="correct_statement" placeholder="需要人工核对来源后确认">
          </label>
          <label class="full">卡片标题
            <input name="card_title" placeholder="可留空，默认使用原文标题">
          </label>
          <label class="full">卡片正文
            <textarea name="card_body" placeholder="可留空，默认生成保守待复核说明"></textarea>
          </label>
        </form>
        <div class="actions">
          <button class="button primary" form="case-import-form" type="submit">导入并进入详情页</button>
          <a class="button" href="#/">返回案例列表</a>
        </div>
      </section>
    </div>
  `;

  renderLayout(context.root, "数据导入 / 管理", body);
  bindUrlImport(context);
  bindBatchUrlImport(context);
  bindMultimodalAnalysis();
  bindManualImportForm(context);
}
