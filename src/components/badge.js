import { escapeHtml } from "../core/html.js";

export function badge(value, tone = "") {
  return `<span class="tag ${escapeHtml(tone)}">${escapeHtml(value)}</span>`;
}
