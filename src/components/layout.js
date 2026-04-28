import { escapeHtml } from "../core/html.js";

function getActiveNavKey(view) {
  if (["manage", "review", "runs"].includes(view)) return view;
  return "";
}

function highlightNav() {
  const hash = window.location.hash || "#/";
  const view = hash.slice(2).split("/")[0].split("?")[0] || "";
  const activeKey = getActiveNavKey(view);
  document.querySelectorAll("[data-nav-key]").forEach((link) => {
    link.classList.toggle("active", link.dataset.navKey === activeKey);
  });
}

export function renderLayout(root, title, body, action = "") {
  root.innerHTML = `
    <section class="toolbar page-toolbar">
      <h2 class="view-title">${escapeHtml(title)}</h2>
      <div class="actions">${action}</div>
    </section>
    <p class="notice system-boundary">本系统只展示权威材料或演示样例的结构化转译结果，不是 AI 独立判断真假。</p>
    <div class="view-body">${body}</div>
  `;
  highlightNav();
}

export function renderLoadError(root, error) {
  root.innerHTML = `<section class="panel"><h2>加载失败</h2><p>${escapeHtml(error.message)}</p></section>`;
}
