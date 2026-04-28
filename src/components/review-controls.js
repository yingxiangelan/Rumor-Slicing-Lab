import { escapeHtml } from "../core/html.js";

const reviewFieldClasses = {
  field_accuracy: "review-field_accuracy",
  evidence_traceability: "review-evidence_traceability",
  logic_clarity: "review-logic_clarity",
  card_safety: "review-card_safety",
  status: "review-status"
};

export function reviewStatusTone(status) {
  if (status === "approved") return "";
  if (status === "rejected") return "coral";
  return "amber";
}

export function renderReviewSelect(name, value, options) {
  const fieldClass = reviewFieldClasses[name] ?? "review-field";
  return `
    <select name="${escapeHtml(name)}" class="${fieldClass}">
      ${options.map(([optionValue, label]) => `
        <option value="${escapeHtml(optionValue)}" ${optionValue === value ? "selected" : ""}>${escapeHtml(label)}</option>
      `).join("")}
    </select>
  `;
}
