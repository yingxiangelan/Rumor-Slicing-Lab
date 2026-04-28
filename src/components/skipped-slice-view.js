import { escapeHtml } from "../core/html.js";

export function renderSkippedSliceView(result, item) {
  return `
    <section class="panel" data-view="slice">
      <div class="tag-row">
        <span class="tag coral">status: ${escapeHtml(result.status)}</span>
        <span class="tag coral">needs_human_review: ${escapeHtml(result.needs_human_review)}</span>
      </div>
      <h2>${escapeHtml(item.title)}</h2>
      <p class="meta">来源：${escapeHtml(item.source_name)} · 发布时间：${escapeHtml(item.published_at)}</p>
      <p class="meta">来源链接：${escapeHtml(item.source_url)}</p>
      <p class="notice warning">${escapeHtml(result.reason)}</p>
      <p>该内容涉及敏感范围或超出 MVP，不生成传播型卡片。AI 在这里只执行安全边界判断和结构化提示，不进行真假裁判。</p>
      <div class="actions">
        <a class="button" href="#/case/${escapeHtml(item.id)}">返回详情页</a>
        <a class="button" href="#/">返回案例列表</a>
      </div>
    </section>
  `;
}
