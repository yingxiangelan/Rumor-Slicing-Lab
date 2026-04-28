import { badge } from "../components/badge.js";
import { renderCaseActions } from "../components/case-actions.js";
import { renderLayout } from "../components/layout.js";
import { renderSkippedSliceView } from "../components/skipped-slice-view.js";
import { escapeHtml } from "../core/html.js";
import { postJson } from "../core/api-client.js";
import { mergeSliceResultIntoCase } from "../core/slice-merge.js";
import { buildMockPromptInput } from "../services/mock-llm.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function renderIssues(title, issues = [], tone = "coral") {
  if (!issues.length) return "";

  return `
    <h4>${escapeHtml(title)}</h4>
    <ul class="check-list">
      ${issues.map((issue) => `
        <li>
          ${badge(issue.code ?? "issue", tone)}
          <p>${escapeHtml(issue.message ?? "")}</p>
          ${issue.path ? `<p class="meta">字段：${escapeHtml(issue.path)}</p>` : ""}
        </li>
      `).join("")}
    </ul>
  `;
}

function renderSliceToolbar(item, hasPayload) {
  const actionButton = hasPayload
    ? `<button id="regenerate-slice-run" class="button primary" type="button">重新生成 AI 切片</button>`
    : `<button id="generate-slice-run" class="button primary" type="button">生成 AI 切片</button>`;

  return `${renderCaseActions(item)}${actionButton}`;
}

function renderRunPanel(payload, options = {}) {
  const validation = payload?.validation ?? { valid: false, errors: [], warnings: [] };
  const provider = payload?.provider ?? "unknown";
  const model = payload?.model ?? "unknown";
  const runId = payload?.run_id ?? "not-created";
  const runLabel = options.runLabel ?? "已缓存切片结果";

  return `
    <section class="panel">
      <div class="tag-row">
        ${badge(runLabel)}
        ${badge(runLabel === "已缓存切片结果" ? "cached slice run" : "fresh slice run", runLabel === "已缓存切片结果" ? "amber" : "")}
        ${badge(`provider: ${provider}`)}
        ${badge(`model: ${model}`)}
        ${badge(`validation: ${validation.valid ? "valid" : "invalid"}`, validation.valid ? "" : "coral")}
      </div>
      <p class="meta">run_id：${escapeHtml(runId)}</p>
      ${runId && runId !== "not-created" ? `<p><a class="button" href="#/runs?run_id=${encodeURIComponent(runId)}">查看 AI 链路运行记录</a></p>` : ""}
      <p class="small">本次切片结果来自后端 /api/slice 的结构化转译记录。AI 不是独立判断真假；是否可用于展示仍取决于来源证据和人工校验。</p>
      ${renderIssues("Schema errors", validation.errors ?? [], "coral")}
      ${renderIssues("Schema warnings", validation.warnings ?? [], "amber")}
    </section>
  `;
}

function renderApiErrorPanel(payload, message = "") {
  const error = payload?.error ?? {};
  const provider = payload?.provider ?? "unknown";
  return `
    <section class="panel">
      <div class="tag-row">
        ${badge("API 切片失败", "coral")}
        ${badge(`provider: ${provider}`, "coral")}
        ${badge(error.code ?? "request_error", "coral")}
      </div>
      <p>${escapeHtml(error.message ?? message ?? "后端 LLM 接口暂不可用。")}</p>
      <p class="notice warning">没有静默使用本地 fallback。请稍后重新生成，或继续保留该案例为待人工复核状态。</p>
    </section>
  `;
}

function renderResultBody(result, item, prompt) {
  const evidencePoints = asArray(result.evidence_points);
  const refutationLogic = asArray(result.refutation_logic);
  const persuasionTactics = asArray(result.persuasion_tactics);
  const riskGroups = asArray(result.risk_groups);

  return `
    <section class="two-column" data-view="slice">
      <article class="panel">
        <div class="tag-row">
          ${badge(result.status ?? "ok")}
          ${badge("不是 AI 独立判断真假", "amber")}
          ${badge(`needs_human_review: ${result.needs_human_review}`, result.needs_human_review ? "coral" : "")}
        </div>
        <h2>结构化切片结果</h2>
        <p><strong>原始说法 / 待反驳说法：</strong>${escapeHtml(result.rumor_claim)}</p>
        <p><strong>正确说法：</strong>${escapeHtml(result.correct_statement)}</p>
        <p><strong>普通用户解释：</strong>${escapeHtml(result.plain_language_summary)}</p>
        <p class="meta">来源依据：${escapeHtml(item.source_name)} · ${escapeHtml(item.source_url)}</p>
        <h3>证据点</h3>
        <ul class="evidence-list">
          ${evidencePoints.length ? evidencePoints.map((point, index) => `
            <li>
              <strong>${index + 1}. ${escapeHtml(point.claim)}</strong>
              <p class="meta">原文片段：${escapeHtml(point.source_excerpt)} · ${escapeHtml(point.source_location)} · ${escapeHtml(point.support_level)}</p>
            </li>
          `).join("") : "<li>证据不足，需要人工确认。</li>"}
        </ul>
        <h3>反驳逻辑</h3>
        <ol class="logic-list">
          ${refutationLogic.length ? refutationLogic.map((step) => `
            <li>
              <strong>步骤 ${escapeHtml(step.step)}</strong>
              <p>${escapeHtml(step.logic)}</p>
              <p class="meta">追溯依据：${escapeHtml(step.based_on)}</p>
            </li>
          `).join("") : "<li>反驳逻辑不足，需要人工确认。</li>"}
        </ol>
      </article>
      <aside class="panel">
        <h3>传播话术</h3>
        ${persuasionTactics.length ? persuasionTactics.map((tactic) => `
          <p><strong>${escapeHtml(tactic.tactic)}</strong>：${escapeHtml(tactic.explanation)} ${tactic.is_inferred ? "（AI 推测分析）" : ""}</p>
        `).join("") : "<p>暂无可追溯传播话术。</p>"}
        <h3>风险人群</h3>
        ${riskGroups.length ? riskGroups.map((group) => `
          <p><strong>${escapeHtml(group.group)}</strong>：${escapeHtml(group.reason)} ${group.is_inferred ? "（AI 推测分析）" : ""}</p>
        `).join("") : "<p>暂无明确风险人群，需要人工确认。</p>"}
        <h3>置信与复核说明</h3>
        <p>${escapeHtml(result.confidence_notes)}</p>
        <h3>Prompt 输入示例</h3>
        <pre class="raw-text">${escapeHtml(prompt.system + "\n\n" + prompt.user)}</pre>
      </aside>
    </section>
  `;
}

function renderSlicePayload(root, item, payload, options = {}) {
  const result = payload?.result;
  const prompt = buildMockPromptInput(item);
  const runPanel = renderRunPanel(payload, options);
  const toolbar = renderSliceToolbar(item, true);

  if (!payload?.ok) {
    renderLayout(
      root,
      "AI 切片结果",
      `<section data-view="slice">${options.errorPanel ?? renderApiErrorPanel(payload)}${runPanel}</section>`,
      toolbar
    );
    bindRegenerateButton(root, options.context, item, payload);
    return;
  }

  if (payload.validation?.valid !== true) {
    renderLayout(
      root,
      "AI 切片结果",
      `<section data-view="slice">${options.errorPanel ?? ""}${runPanel}<section class="panel"><p class="notice warning">Schema 校验未通过，当前结果不会合并为案例结构化字段。</p></section></section>`,
      toolbar
    );
    bindRegenerateButton(root, options.context, item, payload);
    return;
  }

  if (result?.status === "skipped") {
    renderLayout(
      root,
      "AI 切片结果",
      `${runPanel}${renderSkippedSliceView(result, item)}`,
      toolbar
    );
    bindRegenerateButton(root, options.context, item, payload);
    return;
  }

  renderLayout(
    root,
    "AI 切片结果",
    `${options.errorPanel ?? ""}${runPanel}${renderResultBody(result, item, prompt)}`,
    toolbar
  );
  bindRegenerateButton(root, options.context, item, payload);
}

function renderEmptySlicePage(root, item, context) {
  renderLayout(
    root,
    "AI 切片结果",
    `
      <section class="panel" data-view="slice">
        <div class="tag-row">
          ${badge("尚未生成 AI 切片", "amber")}
          ${badge("不会自动调用 /api/slice")}
        </div>
        <p>当前案例还没有会话内 slice run。点击“生成 AI 切片”后才会调用后端接口；浏览器不会持有 API Key。</p>
        <p class="notice warning">AI 只做结构化转译，不是独立判断真假；生成结果仍需人工校验。</p>
      </section>
    `,
    renderSliceToolbar(item, false)
  );
  bindGenerateButton(root, context, item, null);
}

async function fetchSlicePayload(item) {
  return postJson("/api/slice", { case: item }, "Slice API");
}

function makeRequestErrorPayload(error) {
  return {
    ok: false,
    provider: "request",
    model: "none",
    run_id: "request-error",
    error: {
      code: "request_error",
      message: error?.message ?? "后端 LLM 接口暂不可用。"
    },
    validation: {
      valid: false,
      errors: [],
      warnings: []
    }
  };
}

async function generateSliceRun(context, item, previousPayload = null) {
  const { root, store } = context;
  renderLayout(
    root,
    "AI 切片结果",
    `
      <section class="panel" data-view="slice">
        <div class="tag-row">
          ${badge("loading")}
          ${badge("后端 /api/slice")}
        </div>
        <p>正在按用户操作调用后端切片接口。该请求不会在页面加载时自动触发。</p>
      </section>
    `,
    renderCaseActions(item)
  );

  try {
    const payload = await fetchSlicePayload(item);

    if (!payload.ok && previousPayload?.ok) {
      renderSlicePayload(root, item, previousPayload, {
        context,
        runLabel: "已缓存切片结果",
        errorPanel: renderApiErrorPanel(payload)
      });
      return;
    }

    store.setSliceRun(item.id, payload);

    if (payload.ok && payload.validation?.valid === true) {
      store.updateCase(item.id, (caseItem) => mergeSliceResultIntoCase(caseItem, payload));
    }

    renderSlicePayload(root, store.getCase(item.id), payload, {
      context,
      runLabel: "刚刚重新生成"
    });
  } catch (error) {
    const payload = makeRequestErrorPayload(error);

    if (previousPayload?.ok) {
      renderSlicePayload(root, item, previousPayload, {
        context,
        runLabel: "已缓存切片结果",
        errorPanel: renderApiErrorPanel(payload)
      });
      return;
    }

    store.setSliceRun(item.id, payload);
    renderSlicePayload(root, item, payload, {
      context,
      runLabel: "刚刚重新生成"
    });
  }
}

function bindGenerateButton(root, context, item, previousPayload) {
  const button = root.querySelector("#generate-slice-run");
  if (!button) return;
  button.addEventListener("click", () => {
    generateSliceRun(context, item, previousPayload);
  });
}

function bindRegenerateButton(root, context, item, previousPayload) {
  const button = root.querySelector("#regenerate-slice-run");
  if (!button) return;
  button.addEventListener("click", () => {
    generateSliceRun(context, item, previousPayload);
  });
}

export async function renderSlicePage(context, id) {
  const { root, store } = context;
  const item = store.getCase(id);
  if (!item) {
    renderLayout(root, "AI 切片结果", `<section class="panel" data-view="slice"><p>未找到案例。</p></section>`);
    return;
  }

  const cachedPayload = store.getSliceRun(item.id);
  if (cachedPayload) {
    renderSlicePayload(root, item, cachedPayload, {
      context,
      runLabel: "已缓存切片结果"
    });
    return;
  }

  renderEmptySlicePage(root, item, context);
}
