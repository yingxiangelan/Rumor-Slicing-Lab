import { renderLoadError } from "./components/layout.js";
import { renderAuditCardPage } from "./pages/audit-card-page.js";
import { renderCardPage } from "./pages/card-page.js";
import { renderAuditPage } from "./pages/audit-page.js";
import { renderDetailPage } from "./pages/detail-page.js";
import { renderListPage } from "./pages/list-page.js";
import { renderManagePage } from "./pages/manage-page.js";
import { renderReviewPage } from "./pages/review-page.js";
import { renderRunsPage } from "./pages/runs-page.js";
import { renderSlicePage } from "./pages/slice-page.js";
import { postJson, readApiJson, redactSensitiveText } from "./core/api-client.js";
import { createCaseStore } from "./services/case-store.js";

const app = document.querySelector("#app");
const store = createCaseStore();

function emptyRuntimeState() {
  return { cases: [], slice_runs: {}, card_drafts: {}, article_audits: {}, article_audit_reviews: {} };
}

function warnRuntimeState(message) {
  console.warn(`[runtime-state] ${redactSensitiveText(message ?? "runtime state warning")}`);
}

async function saveRuntimeJson(path, body) {
  const payload = await postJson(path, body, "Runtime state API");
  if (!payload.ok) {
    throw new Error(payload.error?.message ?? payload.error?.code ?? "runtime state save failed");
  }
  return payload;
}

function createRuntimeStatePersistence() {
  return {
    saveCase(caseItem) {
      return saveRuntimeJson(`/api/state/case/${encodeURIComponent(caseItem.id)}`, { case: caseItem });
    },

    saveSliceRun(caseId, payload) {
      return saveRuntimeJson(`/api/state/slice-run/${encodeURIComponent(caseId)}`, { payload });
    },

    saveCardDraft(caseId, draft) {
      return saveRuntimeJson(`/api/state/card-draft/${encodeURIComponent(caseId)}`, { draft });
    },

    saveArticleAudit(caseId, audit) {
      return saveRuntimeJson(`/api/state/article-audit/${encodeURIComponent(caseId)}`, { audit });
    },

    saveArticleAuditReview(caseId, reviews) {
      return saveRuntimeJson(`/api/state/article-audit-review/${encodeURIComponent(caseId)}`, { reviews });
    }
  };
}

async function loadRuntimeState() {
  try {
    const response = await fetch("/api/state");
    const payload = await readApiJson(response, "Runtime state API");
    if (!payload.ok) {
      warnRuntimeState(payload.error?.message ?? payload.error?.code ?? "load failed");
      return emptyRuntimeState();
    }
    if (!payload.state || typeof payload.state !== "object") {
      warnRuntimeState("Runtime state API returned an invalid state payload.");
      return emptyRuntimeState();
    }
    return { ...emptyRuntimeState(), ...payload.state };
  } catch (error) {
    warnRuntimeState(error?.message ?? "load failed");
    return emptyRuntimeState();
  }
}

async function loadSeedCases() {
  const response = await fetch("/data/mock-cases.json");
  const seedCases = await readApiJson(response, "Mock cases JSON");
  if (seedCases?.ok === false) {
    throw new Error(seedCases.error?.message ?? "案例数据加载失败。");
  }
  if (!Array.isArray(seedCases)) {
    throw new Error("案例数据加载失败：/data/mock-cases.json 必须返回案例数组。");
  }
  return seedCases;
}

function mergeSeedAndPersistedCases(seedCases, persistedCases = []) {
  const persistedIds = new Set(persistedCases.map((item) => item.id));
  const untouchedSeedCases = seedCases.filter((item) => !persistedIds.has(item.id));
  return [...persistedCases, ...untouchedSeedCases];
}

function getRoute() {
  const hash = window.location.hash || "#/";
  const [pathPart, queryPart = ""] = hash.slice(2).split("?");
  const [view = "", rawId = ""] = pathPart.split("/");
  return {
    view,
    id: rawId ? decodeURIComponent(rawId) : "",
    query: new URLSearchParams(queryPart)
  };
}

function route() {
  const { view, id, query } = getRoute();
  const context = { root: app, store, route };

  if (!view) return renderListPage(context);
  if (view === "case") return renderDetailPage(context, id);
  if (view === "slice") return renderSlicePage(context, id);
  if (view === "audit") return renderAuditPage(context, id);
  if (view === "audit-card") return renderAuditCardPage(context, id);
  if (view === "card") return renderCardPage(context, id);
  if (view === "manage") return renderManagePage(context);
  if (view === "review") return renderReviewPage(context);
  if (view === "runs") return renderRunsPage(context, query);

  return renderListPage(context);
}

async function init() {
  const seedCases = await loadSeedCases();
  const persistedRuntimeState = await loadRuntimeState();
  store.setCases(mergeSeedAndPersistedCases(seedCases, persistedRuntimeState.cases));
  store.setSliceRuns(persistedRuntimeState.slice_runs);
  store.setCardDrafts(persistedRuntimeState.card_drafts);
  store.setArticleAudits(persistedRuntimeState.article_audits);
  store.setArticleAuditReviewsMap(persistedRuntimeState.article_audit_reviews);
  store.setPersistence(createRuntimeStatePersistence());
  window.addEventListener("hashchange", route);
  route();
}

init().catch((error) => {
  renderLoadError(app, error);
});
