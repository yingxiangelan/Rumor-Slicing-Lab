import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const defaultRuntimeState = Object.freeze({
  version: 1,
  cases: [],
  slice_runs: {},
  card_drafts: {},
  article_audits: {},
  article_audit_reviews: {},
  updated_at: ""
});

const secretKeyPattern = /(?:api[_-]?key|authorization|secret|token|env)/i;

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function sanitizeForStorage(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForStorage(item));
  }

  if (value && typeof value === "object") {
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      if (secretKeyPattern.test(key)) continue;
      output[key] = sanitizeForStorage(item);
    }
    return output;
  }

  return value;
}

function normalizeState(state = {}) {
  const safeState = sanitizeForStorage(state);
  return {
    version: 1,
    cases: Array.isArray(safeState.cases) ? safeState.cases : [],
    slice_runs: safeState.slice_runs && typeof safeState.slice_runs === "object" && !Array.isArray(safeState.slice_runs)
      ? safeState.slice_runs
      : {},
    card_drafts: safeState.card_drafts && typeof safeState.card_drafts === "object" && !Array.isArray(safeState.card_drafts)
      ? safeState.card_drafts
      : {},
    article_audits: safeState.article_audits && typeof safeState.article_audits === "object" && !Array.isArray(safeState.article_audits)
      ? safeState.article_audits
      : {},
    article_audit_reviews: safeState.article_audit_reviews && typeof safeState.article_audit_reviews === "object" && !Array.isArray(safeState.article_audit_reviews)
      ? safeState.article_audit_reviews
      : {},
    updated_at: typeof safeState.updated_at === "string" ? safeState.updated_at : ""
  };
}

function upsertCase(cases, caseItem) {
  const nextCases = [...cases];
  const index = nextCases.findIndex((item) => item.id === caseItem.id);
  if (index >= 0) {
    nextCases[index] = caseItem;
  } else {
    nextCases.unshift(caseItem);
  }
  return nextCases;
}

function createDefaultState(error = null) {
  const state = clone(defaultRuntimeState);
  if (error) {
    state.storage_error = {
      code: "storage_error",
      message: error?.message ?? "Runtime store read failed."
    };
  }
  return state;
}

export function createLocalStore(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const storePath = options.filePath ?? join(rootDir, "data", "runtime-store.json");
  const tmpPath = `${storePath}.tmp`;

  async function ensureStoreFile() {
    await mkdir(dirname(storePath), { recursive: true });
    try {
      await readFile(storePath, "utf8");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      await writeState(defaultRuntimeState);
    }
  }

  async function readState() {
    try {
      await ensureStoreFile();
      const raw = await readFile(storePath, "utf8");
      return normalizeState(JSON.parse(raw));
    } catch (error) {
      return createDefaultState(error);
    }
  }

  async function writeState(state) {
    const nextState = normalizeState({
      ...state,
      updated_at: new Date().toISOString()
    });
    await mkdir(dirname(storePath), { recursive: true });
    await writeFile(tmpPath, `${JSON.stringify(nextState, null, 2)}\n`, "utf8");
    await rename(tmpPath, storePath);
    return nextState;
  }

  async function updateState(updater) {
    const current = await readState();
    const next = updater(normalizeState(current));
    return writeState(next);
  }

  async function saveCase(caseItem) {
    if (!caseItem?.id) {
      throw new Error("case.id is required");
    }
    return updateState((state) => ({
      ...state,
      cases: upsertCase(state.cases, sanitizeForStorage(caseItem))
    }));
  }

  async function saveSliceRun(caseId, payload) {
    if (!caseId) throw new Error("case id is required");
    return updateState((state) => ({
      ...state,
      slice_runs: {
        ...state.slice_runs,
        [caseId]: sanitizeForStorage(payload)
      }
    }));
  }

  async function saveCardDraft(caseId, draft) {
    if (!caseId) throw new Error("case id is required");
    return updateState((state) => ({
      ...state,
      card_drafts: {
        ...state.card_drafts,
        [caseId]: sanitizeForStorage(draft)
      }
    }));
  }

  async function saveArticleAudit(caseId, audit) {
    if (!caseId) throw new Error("case id is required");
    return updateState((state) => ({
      ...state,
      article_audits: {
        ...state.article_audits,
        [caseId]: sanitizeForStorage(audit)
      }
    }));
  }

  async function saveArticleAuditReview(caseId, reviews) {
    if (!caseId) throw new Error("case id is required");
    return updateState((state) => ({
      ...state,
      article_audit_reviews: {
        ...state.article_audit_reviews,
        [caseId]: sanitizeForStorage(reviews)
      }
    }));
  }

  async function saveReview(caseId, reviewPatch = {}) {
    if (!caseId) throw new Error("case id is required");
    return updateState((state) => {
      const index = state.cases.findIndex((item) => item.id === caseId);
      if (index < 0) {
        const error = new Error("case not found");
        error.code = "not_found";
        throw error;
      }

      const cases = [...state.cases];
      const current = cases[index];
      cases[index] = sanitizeForStorage({
        ...current,
        needs_human_review: reviewPatch.needs_human_review ?? current.needs_human_review,
        review: {
          ...(current.review ?? {}),
          ...(reviewPatch.review ?? {})
        }
      });
      return {
        ...state,
        cases
      };
    });
  }

  return {
    storePath,
    readState,
    writeState,
    saveCase,
    saveSliceRun,
    saveCardDraft,
    saveArticleAudit,
    saveArticleAuditReview,
    saveReview
  };
}
