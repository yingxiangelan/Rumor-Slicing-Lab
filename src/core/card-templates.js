import { escapeHtml } from "./html.js";
import { getSourceStatusLabel } from "./source-status.js";

export const CARD_TEMPLATES = [
  {
    id: "myth_fact",
    name: "Myth vs Fact",
    description: "适合短结论对照，突出正确说法和关键证据，弱化原始说法。",
    requiredFields: ["correctStatement", "rumorClaim", "evidenceText", "sourceUrl", "needsHumanReview"],
    safetyNotes: [
      "原始说法必须标记为原始说法，不能作为最大标题。",
      "正确说法、来源和人工复核状态必须可见。"
    ]
  },
  {
    id: "evidence_stack",
    name: "Evidence Stack",
    description: "适合展示多条证据如何支撑反驳结论。",
    requiredFields: ["title", "evidenceOptions", "correctStatement", "sourceUrl", "needsHumanReview"],
    safetyNotes: [
      "证据点必须来自来源材料，证据不足时显示需要人工确认。",
      "来源提示和复核状态不能隐藏。"
    ]
  },
  {
    id: "refutation_steps",
    name: "Refutation Steps",
    description: "适合用 2-3 个步骤解释为什么原说法不可靠。",
    requiredFields: ["title", "refutationLogic", "correctStatement", "sourceUrl", "needsHumanReview"],
    safetyNotes: [
      "反驳步骤必须能追溯到证据或明确标注为解释性归纳。",
      "不要把 AI 推测写成权威结论，原始说法不能被放大。"
    ]
  }
];

export function getCardTemplate(templateId) {
  return CARD_TEMPLATES.find((template) => template.id === templateId) ?? CARD_TEMPLATES[0];
}

function renderReviewStatus(draft) {
  return draft.needsHumanReview
    ? "needs_human_review: true / 需要人工确认"
    : "needs_human_review: false / 已复核";
}

function renderSourceFooter(draft) {
  return `
    <div class="source-strip">
      来源提示：${escapeHtml(draft.sourceName)} · ${escapeHtml(draft.sourceUrl)} · ${escapeHtml(getSourceStatusLabel(draft.sourceStatus))}。
      复核状态：${escapeHtml(renderReviewStatus(draft))}。本卡片不是 AI 独立判断真假。
    </div>
  `;
}

function renderMythFact(draft) {
  return `
    <article class="rumor-card card-template myth-fact" data-card-template="myth_fact">
      <div class="card-kicker">基于来源材料的科普转译</div>
      <h2>${escapeHtml(draft.title)}</h2>
      <section class="fact-block">
        <p class="label">正确说法</p>
        <p class="fact-text">${escapeHtml(draft.correctStatement || draft.body)}</p>
      </section>
      <section class="evidence-block">
        <p class="label">关键证据</p>
        <p>${escapeHtml(draft.evidenceText)}</p>
      </section>
      <section class="rumor-claim-block">
        <p class="label">原始说法 / 待核对说法</p>
        <p>${escapeHtml(draft.rumorClaim)}</p>
      </section>
      <p class="card-body-text">${escapeHtml(draft.body)}</p>
      ${renderSourceFooter(draft)}
    </article>
  `;
}

function renderEvidenceStack(draft) {
  const evidenceItems = draft.evidenceOptions.slice(0, 3);
  return `
    <article class="rumor-card card-template evidence-stack" data-card-template="evidence_stack">
      <div class="card-kicker">证据链可视化</div>
      <h2>${escapeHtml(draft.title)}</h2>
      <p class="card-body-text">${escapeHtml(draft.body)}</p>
      <section class="fact-block">
        <p class="label">正确说法</p>
        <p class="fact-text">${escapeHtml(draft.correctStatement)}</p>
      </section>
      <ol class="card-evidence-stack">
        ${evidenceItems.map((point, index) => `
          <li>
            <span class="evidence-number">${index + 1}</span>
            <p>${escapeHtml(index === draft.evidenceIndex ? draft.evidenceText : point.source_excerpt)}</p>
          </li>
        `).join("")}
      </ol>
      <section class="rumor-claim-block compact">
        <p class="label">原始说法 / 待核对说法</p>
        <p>${escapeHtml(draft.rumorClaim)}</p>
      </section>
      ${renderSourceFooter(draft)}
    </article>
  `;
}

function renderRefutationSteps(draft) {
  const steps = draft.refutationLogic.slice(0, 3);
  return `
    <article class="rumor-card card-template refutation-steps" data-card-template="refutation_steps">
      <div class="card-kicker">三步反驳逻辑</div>
      <h2>${escapeHtml(draft.title)}</h2>
      <p class="card-body-text">${escapeHtml(draft.body)}</p>
      <ol class="card-step-list">
        ${steps.map((step, index) => `
          <li>
            <span class="step-index">步骤 ${index + 1}</span>
            <p>${escapeHtml(step.logic)}</p>
            <small>追溯依据：${escapeHtml(step.based_on || draft.evidenceText)}</small>
          </li>
        `).join("")}
      </ol>
      <section class="fact-block">
        <p class="label">正确说法</p>
        <p class="fact-text">${escapeHtml(draft.correctStatement)}</p>
      </section>
      <section class="rumor-claim-block compact">
        <p class="label">原始说法 / 待核对说法</p>
        <p>${escapeHtml(draft.rumorClaim)}</p>
      </section>
      ${renderSourceFooter(draft)}
    </article>
  `;
}

export function renderCardTemplate(draft) {
  const template = getCardTemplate(draft.templateId);

  if (template.id === "evidence_stack") return renderEvidenceStack(draft);
  if (template.id === "refutation_steps") return renderRefutationSteps(draft);
  return renderMythFact(draft);
}
