import { applyArticleClaimReviewUpdate } from "../core/article-claim-review.js";

export function createCaseStore(initialCases = [], options = {}) {
  let cases = [...initialCases];
  const cardDrafts = new Map();
  const sliceRuns = new Map();
  const articleAudits = new Map();
  const articleAuditReviews = new Map();
  const listeners = new Set();
  const persistenceWarnings = [];
  let persistence = options.persistence ?? null;

  function toStoredCardDraft(caseId, draft = {}) {
    return {
      caseId,
      templateId: draft.templateId,
      title: draft.title,
      body: draft.body,
      evidenceIndex: draft.evidenceIndex,
      evidenceText: draft.evidenceText
    };
  }

  function notify() {
    listeners.forEach((listener) => listener(cases));
  }

  function cloneSliceRun(payload) {
    return payload ? JSON.parse(JSON.stringify(payload)) : null;
  }

  function cloneArticleAudit(payload) {
    return payload ? JSON.parse(JSON.stringify(payload)) : null;
  }

  function cloneArticleAuditReviews(reviews) {
    return reviews ? JSON.parse(JSON.stringify(reviews)) : {};
  }

  function persist(action) {
    if (!persistence) return;
    Promise.resolve()
      .then(action)
      .catch((error) => {
        const message = error?.message ?? "state persistence failed";
        persistenceWarnings.push(message);
        console.warn(`[runtime-state] ${message}`);
      });
  }

  return {
    setPersistence(nextPersistence) {
      persistence = nextPersistence;
    },

    getPersistenceWarnings() {
      return [...persistenceWarnings];
    },

    getCases() {
      return cases;
    },

    getCase(id) {
      if (!id) return cases[0] ?? null;
      return cases.find((item) => item.id === id) ?? null;
    },

    setCases(nextCases) {
      cases = [...nextCases];
      notify();
    },

    addCase(caseItem) {
      cases = [caseItem, ...cases];
      notify();
      persist(() => persistence.saveCase(caseItem));
    },

    updateCase(id, updater) {
      let updatedCase = null;
      cases = cases.map((item) => {
        if (item.id !== id) return item;
        updatedCase = updater(item);
        return updatedCase;
      });
      notify();
      if (updatedCase) {
        persist(() => persistence.saveCase(updatedCase));
      }
    },

    getCardDraft(caseId) {
      return cardDrafts.get(caseId) ?? null;
    },

    setCardDraft(caseId, draft) {
      const storedDraft = toStoredCardDraft(caseId, draft);
      cardDrafts.set(caseId, storedDraft);
      notify();
      persist(() => persistence.saveCardDraft(caseId, storedDraft));
    },

    updateCardDraft(caseId, updater) {
      const currentDraft = cardDrafts.get(caseId) ?? null;
      const nextDraft = updater(currentDraft);

      if (!nextDraft) {
        cardDrafts.delete(caseId);
      } else {
        cardDrafts.set(caseId, toStoredCardDraft(caseId, nextDraft));
      }

      notify();
      if (nextDraft) {
        const storedDraft = toStoredCardDraft(caseId, nextDraft);
        persist(() => persistence.saveCardDraft(caseId, storedDraft));
      }
    },

    clearCardDraft(caseId) {
      cardDrafts.delete(caseId);
      notify();
    },

    setCardDrafts(nextDrafts = {}) {
      cardDrafts.clear();
      Object.entries(nextDrafts).forEach(([caseId, draft]) => {
        cardDrafts.set(caseId, toStoredCardDraft(caseId, draft));
      });
      notify();
    },

    getSliceRun(caseId) {
      return sliceRuns.get(caseId) ?? null;
    },

    setSliceRun(caseId, payload) {
      const storedPayload = cloneSliceRun(payload);
      sliceRuns.set(caseId, storedPayload);
      notify();
      persist(() => persistence.saveSliceRun(caseId, storedPayload));
    },

    clearSliceRun(caseId) {
      sliceRuns.delete(caseId);
      notify();
    },

    setSliceRuns(nextRuns = {}) {
      sliceRuns.clear();
      Object.entries(nextRuns).forEach(([caseId, payload]) => {
        sliceRuns.set(caseId, cloneSliceRun(payload));
      });
      notify();
    },

    getArticleAudit(caseId) {
      return articleAudits.get(caseId) ?? null;
    },

    setArticleAudit(caseId, payload) {
      const storedPayload = cloneArticleAudit(payload);
      articleAudits.set(caseId, storedPayload);
      notify();
      persist(() => persistence.saveArticleAudit(caseId, storedPayload));
    },

    clearArticleAudit(caseId) {
      articleAudits.delete(caseId);
      notify();
    },

    setArticleAudits(nextAudits = {}) {
      articleAudits.clear();
      Object.entries(nextAudits).forEach(([caseId, payload]) => {
        articleAudits.set(caseId, cloneArticleAudit(payload));
      });
      notify();
    },

    getArticleAuditReviews(caseId) {
      return cloneArticleAuditReviews(articleAuditReviews.get(caseId));
    },

    setArticleAuditReviews(caseId, reviews = {}) {
      const storedReviews = cloneArticleAuditReviews(reviews);
      articleAuditReviews.set(caseId, storedReviews);
      notify();
      persist(() => persistence.saveArticleAuditReview(caseId, storedReviews));
    },

    updateArticleAuditReview(caseId, claimId, reviewPatch = {}, options = {}) {
      const currentReviews = articleAuditReviews.get(caseId) ?? {};
      const nextReviews = applyArticleClaimReviewUpdate(currentReviews, claimId, reviewPatch, options);
      articleAuditReviews.set(caseId, nextReviews);
      notify();
      persist(() => persistence.saveArticleAuditReview(caseId, nextReviews));
    },

    setArticleAuditReviewsMap(nextReviews = {}) {
      articleAuditReviews.clear();
      Object.entries(nextReviews).forEach(([caseId, reviews]) => {
        articleAuditReviews.set(caseId, cloneArticleAuditReviews(reviews));
      });
      notify();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
