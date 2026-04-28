import { escapeHtml } from "../core/html.js";

export function renderCaseActions(item) {
  return `
    <a class="button" href="#/case/${escapeHtml(item.id)}">查看详情</a>
    <a class="button" href="#/slice/${escapeHtml(item.id)}">AI 切片</a>
    <a class="button" href="#/audit/${escapeHtml(item.id)}">文章审查</a>
    <a class="button" href="#/audit-card/${escapeHtml(item.id)}">多点辟谣卡</a>
    <a class="button primary" href="#/card/${escapeHtml(item.id)}">卡片预览</a>
    <a class="button" href="#/runs">AI 链路</a>
  `;
}
