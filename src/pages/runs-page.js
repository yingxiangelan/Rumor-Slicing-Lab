import { badge } from "../components/badge.js";
import { renderLayout } from "../components/layout.js";
import { postJson, readApiJson, redactSensitiveText } from "../core/api-client.js";
import { escapeHtml } from "../core/html.js";

const commonRunErrors = ["schema_error", "missing_api_key", "image_payload_unsupported"];
const COMMON_ERROR_LABELS = {
  schema_error: "结构校验失败",
  missing_api_key: "缺少 API 密钥",
  image_payload_unsupported: "当前代理不支持图片输入"
};

/* ── label helpers ─────────────────────── */

const RUN_TYPE_LABELS = {
  slice: "AI 切片", article_audit: "文章审查", multimodal: "多模态"
};

function runTypeLabel(type) { return RUN_TYPE_LABELS[type] ?? type ?? "未知"; }

/* ── redaction ─────────────────────────── */

function safeJsonSummary(value, maxLength = 1800) {
  const text = typeof value === "string"
    ? value
    : JSON.stringify(value ?? null, null, 2);
  return redactSensitiveText(text
    .replace(/data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+/g, "[redacted image data]")
    .replace(/[A-Za-z0-9._%+-]+_API_KEY[A-Za-z0-9._%+-]*/g, "[redacted api key marker]")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted openai key]")
    .replace(/AIza[A-Za-z0-9_-]{8,}/g, "[redacted google key]")
    .replace(/gh[pousr]_[A-Za-z0-9_]{8,}/g, "[redacted github token]"))
    .slice(0, maxLength);
}

function getRunTitle(run = {}) {
  return run.input?.title
    || run.context?.title
    || run.context?.source_name
    || run.input?.source_name
    || "未命名输入材料";
}

function validationTone(validation = {}) {
  return validation.valid ? "" : "coral";
}

function shortId(id = "") {
  return id.length > 12 ? id.slice(0, 8) + "…" : id;
}

/* ── validation issues ─────────────────── */

function renderIssueList(title, issues = []) {
  if (!Array.isArray(issues) || !issues.length) {
    return `<p class="small">${escapeHtml(title)}：无</p>`;
  }

  return `
    <section class="run-subsection">
      <h4>${escapeHtml(title)}</h4>
      <ul class="check-list">
        ${issues.map((issue) => `
          <li>
            <strong>${escapeHtml(issue.code ?? issue.path ?? "issue")}</strong>
            <p>${escapeHtml(issue.message ?? JSON.stringify(issue))}</p>
          </li>
        `).join("")}
      </ul>
    </section>
  `;
}

/* ── provider config cards ─────────────── */

function renderProviderConfig(title, payload = {}, options = {}) {
  if (payload?.ok === false) {
    return `
      <article class="provider-status-card">
        <h4>${escapeHtml(title)}</h4>
        <div class="tag-row">
          ${badge("配置异常", "coral")}
          ${badge(payload.error?.code ?? "unknown_error", "coral")}
        </div>
        <p>${escapeHtml(payload.error?.message ?? "配置读取失败。")}</p>
      </article>
    `;
  }

  const capabilities = payload.capabilities ?? {};
  const isMock = payload.provider === "mock";
  return `
    <article class="provider-status-card">
      <h4>${escapeHtml(title)}${options.srLabel ? `<span class="sr-only">${escapeHtml(options.srLabel)}</span>` : ""}<span class="sr-only"> — ${options.kind ?? "provider"}</span></h4>
      <div class="tag-row">
        ${badge(`${escapeHtml(payload.provider ?? "未知")}`, isMock ? "amber" : "")}
        ${badge(`模型：${escapeHtml(payload.model || "未配置")}`)}
        ${isMock ? badge("当前是 mock 模式", "amber") : ""}
        ${badge(`API 密钥：${payload.has_api_key ? "已配置" : "未配置"}`)}
      </div>
      <dl class="compact-definition-list">
        <div><dt>${escapeHtml(options.kind === "LLM" ? "LLM 接口地址" : "多模态接口地址")}<span class="sr-only">${escapeHtml(options.kind === "LLM" ? "LLM base_url" : "multimodal base_url")}</span></dt><dd>${escapeHtml(payload.base_url || "无")}</dd></div>
        <div><dt>远程调用<span class="sr-only">allow_remote</span></dt><dd>${payload.allow_remote ? "允许" : "禁止"}</dd></div>
        <div><dt>模型列表端点<span class="sr-only">models_endpoint</span></dt><dd>${escapeHtml(capabilities.models_endpoint ?? "未知")}</dd></div>
        <div><dt>模型可用<span class="sr-only">model_available</span></dt><dd>${capabilities.model_available ? "是" : "否"}</dd></div>
        <div><dt>文本对话<span class="sr-only">text_chat</span></dt><dd>${escapeHtml(capabilities.text_chat ?? "未知")}</dd></div>
        <div><dt>图片输入<span class="sr-only">image_input capability</span></dt><dd>${escapeHtml(capabilities.image_input ?? "不适用")}</dd></div>
      </dl>
    </article>
  `;
}

/* ── diagnostics ───────────────────────── */

function renderDiagnosticsPayload(payload = {}) {
  const capabilities = payload.capabilities ?? {};
  return `
    <article class="provider-status-card">
      <h4>LLM 诊断结果<span class="sr-only">LLM diagnostics</span></h4>
      <div class="tag-row">
        ${badge(`状态：${payload.ok ? "正常" : "异常"}`, payload.ok ? "" : "coral")}
        ${badge(`${escapeHtml(payload.provider ?? "未知")}`)}
        ${badge(`模型：${escapeHtml(payload.model || "未配置")}`)}
        ${payload.error ? badge(payload.error.code ?? "error", "coral") : ""}
      </div>
      ${payload.error ? `<p class="notice warning">${escapeHtml(payload.error.message ?? "诊断失败")}</p>` : ""}
      ${payload.message ? `<p class="notice">${escapeHtml(payload.message)}</p>` : ""}
      <dl class="compact-definition-list">
        <div><dt>接口安全性<span class="sr-only">base_url_safety</span></dt><dd>${escapeHtml(capabilities.base_url_safety ?? "未知")}</dd></div>
        <div><dt>模型列表端点<span class="sr-only">models_endpoint</span></dt><dd>${escapeHtml(capabilities.models_endpoint ?? "未知")}</dd></div>
        <div><dt>模型可用<span class="sr-only">model_available</span></dt><dd>${escapeHtml(String(capabilities.model_available ?? "未知"))}</dd></div>
        <div><dt>文本对话<span class="sr-only">text_chat</span></dt><dd>${escapeHtml(capabilities.text_chat ?? "未知")}</dd></div>
        <div><dt>文本错误码<span class="sr-only">text_error_code</span></dt><dd>${escapeHtml(capabilities.text_error_code ?? "")}</dd></div>
      </dl>
      <p class="small">诊断只验证本地文本 chat 链路；text chat 可用不代表 image input 可用，图片能力仍以多模态 diagnostics 为准。</p>
    </article>
  `;
}

/* ── run detail card ───────────────────── */

function renderRunDetail(run, type, highlightedRunId) {
  const validation = run.validation ?? { valid: false, errors: [], warnings: [] };
  const error = run.error ?? null;
  const isHighlighted = highlightedRunId && run.run_id === highlightedRunId;
  const runType = run.type ?? type;

  return `
    <details class="panel run-detail ${isHighlighted ? "highlighted" : ""}" data-run-id="${escapeHtml(run.run_id ?? "")}" data-run-type="${escapeHtml(runType)}" ${isHighlighted ? "open" : ""}>
      <summary class="run-summary-row">
        <span class="run-summary-title">${escapeHtml(getRunTitle(run))}</span>
        <span class="tag-row">
          ${badge(`${runTypeLabel(runType)}`, runType === "article_audit" ? "" : "amber")}
          ${badge(`${escapeHtml(run.provider ?? "未知")}`)}
          ${badge(`${escapeHtml(run.model ?? "未知")}`)}
          ${badge(`校验：${validation.valid ? "通过" : "未通过"}`, validationTone(validation))}
          ${error ? badge(error.code ?? "error", "coral") : ""}
        </span>
        <span class="sr-only">run type: ${escapeHtml(runType)}</span>
      </summary>
      <div class="run-card-body">
        <div class="run-meta-grid">
          <p><strong>运行 ID</strong><br><code>${escapeHtml(shortId(run.run_id ?? ""))}</code><span class="sr-only"> run_id: ${escapeHtml(run.run_id ?? "")}</span></p>
          <p><strong>时间</strong><br>${escapeHtml(run.created_at ?? "")}<span class="sr-only">created_at</span></p>
          <p><strong>输入材料</strong><br>${escapeHtml(getRunTitle(run))}<span class="sr-only">input title</span></p>
          <p><strong>错误</strong><br>${escapeHtml(error ? `${error.code}: ${error.message}` : "无")}</p>
        </div>

        <div class="run-pipeline-steps">
          <details class="run-subsection">
            <summary><strong>① 输入材料</strong><span class="sr-only"> input 摘要</span></summary>
            <pre class="raw-text">${escapeHtml(safeJsonSummary(run.input ?? run.context ?? run.image))}</pre>
          </details>
          <details class="run-subsection">
            <summary><strong>② 提示词约束</strong><span class="sr-only"> prompt 摘要</span></summary>
            <pre class="raw-text">${escapeHtml(safeJsonSummary(run.prompt))}</pre>
          </details>
          <details class="run-subsection">
            <summary><strong>③ 模型原始输出</strong><span class="sr-only"> raw_model_output 摘要</span></summary>
            <pre class="raw-text">${escapeHtml(safeJsonSummary(run.raw_model_output))}</pre>
          </details>
          <details class="run-subsection">
            <summary><strong>④ 结构化解析结果</strong><span class="sr-only"> parsed_result 摘要</span></summary>
            <pre class="raw-text">${escapeHtml(safeJsonSummary(run.parsed_result))}</pre>
          </details>
        </div>

        ${renderIssueList("校验错误", validation.errors)}
        ${renderIssueList("校验警告", validation.warnings)}
      </div>
    </details>
  `;
}

/* ── run list ──────────────────────────── */

function renderRunsContent(llmRuns = [], multimodalRuns = [], highlightedRunId = "") {
  const allRuns = [
    ...llmRuns.map((run) => ({ run, type: run.type === "article_audit" ? "article_audit" : "slice" })),
    ...multimodalRuns.map((run) => ({ run, type: "multimodal" }))
  ].sort((a, b) => String(b.run.created_at ?? "").localeCompare(String(a.run.created_at ?? "")));

  if (!allRuns.length) {
    return `<section class="panel"><p>暂无模型调用记录。先运行一次 AI 切片或多模态诊断后再查看。</p></section>`;
  }

  return `
    <section class="run-list">
      ${allRuns.map(({ run, type }) => renderRunDetail(run, type, highlightedRunId)).join("")}
    </section>
  `;
}

/* ── data loaders ──────────────────────── */

async function loadRuns(root, highlightedRunId) {
  const target = root.querySelector("#runs-content");
  if (!target) return;

  try {
    const [llmResponse, multimodalResponse] = await Promise.all([
      fetch("/api/llm-runs"),
      fetch("/api/multimodal-runs")
    ]);
    const [llmPayload, multimodalPayload] = await Promise.all([
      readApiJson(llmResponse, "LLM runs API"),
      readApiJson(multimodalResponse, "Multimodal runs API")
    ]);
    if (llmPayload.ok === false || multimodalPayload.ok === false) {
      const error = llmPayload.ok === false ? llmPayload.error : multimodalPayload.error;
      target.innerHTML = `<section class="panel"><p class="notice warning">运行记录加载失败：${escapeHtml(error?.code ?? "api_error")} / ${escapeHtml(error?.message ?? "unknown error")}</p></section>`;
      return;
    }

    target.innerHTML = renderRunsContent(llmPayload.runs ?? [], multimodalPayload.runs ?? [], highlightedRunId);
  } catch (error) {
    target.innerHTML = `<section class="panel"><p class="notice warning">运行记录加载失败：${escapeHtml(error?.message ?? "unknown error")}</p></section>`;
  }
}

async function loadProviderStatus(root) {
  const target = root.querySelector("#provider-config-status");
  if (!target) return;

  try {
    const [llmResponse, multimodalResponse] = await Promise.all([
      fetch("/api/llm/config"),
      fetch("/api/multimodal/config")
    ]);
    const [llmPayload, multimodalPayload] = await Promise.all([
      readApiJson(llmResponse, "LLM config API"),
      readApiJson(multimodalResponse, "Multimodal config API")
    ]);

    target.innerHTML = `
      ${renderProviderConfig("文本模型", llmPayload, { kind: "LLM", srLabel: "LLM provider" })}
      ${renderProviderConfig("多模态模型", multimodalPayload, { kind: "multimodal" })}
    `;
  } catch (error) {
    target.innerHTML = `<p class="notice warning">模型配置读取失败：${escapeHtml(error?.message ?? "unknown error")}</p>`;
  }
}

function bindDiagnostics(root) {
  const button = root.querySelector("#run-llm-diagnostics");
  const target = root.querySelector("#llm-diagnostics-result");
  if (!button || !target) return;

  button.addEventListener("click", async () => {
    button.disabled = true;
    target.innerHTML = `<p class="notice">正在运行文本模型诊断，不会读取或显示 API 密钥。<span class="sr-only">LLM diagnostics</span></p>`;
    try {
      const payload = await postJson("/api/llm/diagnostics", {}, "LLM diagnostics API");
      target.innerHTML = renderDiagnosticsPayload(payload);
    } catch (error) {
      target.innerHTML = `<p class="notice warning">LLM diagnostics 请求失败：${escapeHtml(error?.message ?? "unknown error")}</p>`;
    } finally {
      button.disabled = false;
    }
  });
}

/* ── page entry ────────────────────────── */

export function renderRunsPage(context, query = new URLSearchParams()) {
  const highlightedRunId = query.get("run_id") ?? "";
  const body = `
    <section data-view="runs">
      <div class="runs-header">
        <h2>从输入到人工复核的可解释链路</h2>
        <p>展示模型输入、提示词约束、原始输出、结构校验和人工复核状态。</p>
        <p class="notice warning">AI 是结构化转译助手，不是真假裁判；validation 通过不代表可发布，仍需人工复核。</p>
      </div>

      <div class="runs-pipeline-explainer">
        <h3>处理流程</h3>
        <div class="ai-pipeline-strip pipeline-flow" aria-label="AI 链路阶段">
          <div class="pipeline-step-card">
            <span class="pipeline-step-num">1</span>
            <strong>输入材料</strong>
            <small>权威辟谣文章正文</small>
          </div>
          <div class="pipeline-step-card">
            <span class="pipeline-step-num">2</span>
            <strong>提示词约束</strong>
            <small>系统指令 + 输出结构<span class="sr-only">Prompt + schema</span></small>
          </div>
          <div class="pipeline-step-card">
            <span class="pipeline-step-num">3</span>
            <strong>模型原始输出</strong>
            <small>模型返回原始 JSON</small>
          </div>
          <div class="pipeline-step-card">
            <span class="pipeline-step-num">4</span>
            <strong>结构校验</strong>
            <small>字段与类型校验<span class="sr-only">Schema validation</span></small>
          </div>
          <div class="pipeline-step-card">
            <span class="pipeline-step-num">5</span>
            <strong>人工复核</strong>
            <small>通过后仍需人工复核</small>
          </div>
        </div>
        <p class="small">常见错误：${commonRunErrors.map((code) => `${COMMON_ERROR_LABELS[code] ?? code}（<span class="sr-only">${escapeHtml(code)}</span>）`).join("、")}。校验通过不代表内容可发布，仍需人工复核。</p>
      </div>

      <section class="panel runs-provider-section">
        <h3>模型配置状态</h3>
        <p class="small">后端当前文本模型和多模态模型配置，不显示真实 API 密钥。当前使用 mock 模式时不会调用真实 API。</p>
        <div id="provider-config-status" class="provider-status-grid">
          <p class="small">正在读取 LLM provider 与 multimodal provider 配置...</p>
        </div>
        <div class="actions">
          <button id="run-llm-diagnostics" class="button" type="button">运行 LLM 诊断</button>
        </div>
        <div id="llm-diagnostics-result" class="provider-diagnostics-result"></div>
      </section>

      <section class="runs-list-section">
        <h3>运行记录</h3>
        <div id="runs-content" class="runs-content">
          <section class="panel"><p>正在加载运行记录...</p></section>
        </div>
      </section>
    </section>
  `;

  renderLayout(context.root, "AI 链路审计台", body);
  loadProviderStatus(context.root);
  bindDiagnostics(context.root);
  loadRuns(context.root, highlightedRunId);
}
