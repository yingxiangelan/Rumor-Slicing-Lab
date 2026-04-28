const VERIFIED_STATUS = "verified";

const STOP_TERMS = new Set([
  "一个",
  "一些",
  "这个",
  "那个",
  "可以",
  "需要",
  "进行",
  "文章",
  "说法",
  "网传",
  "核实",
  "核查",
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "article",
  "claim",
  "source"
]);

function cleanText(value = "") {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function compactText(value = "", maxLength = 180) {
  const text = cleanText(value);
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function hasUsableEvidence(caseItem = {}) {
  const evidencePoints = Array.isArray(caseItem.evidence_points) ? caseItem.evidence_points : [];
  return Boolean(
    cleanText(caseItem.raw_text) ||
    cleanText(caseItem.plain_language_summary) ||
    evidencePoints.some((point) => cleanText(point?.source_excerpt) || cleanText(point?.claim))
  );
}

function getEvidencePointsText(caseItem = {}) {
  const evidencePoints = Array.isArray(caseItem.evidence_points) ? caseItem.evidence_points : [];
  return evidencePoints
    .map((point) => [
      point?.claim,
      point?.source_excerpt,
      point?.source_location
    ].map(cleanText).filter(Boolean).join(" "))
    .filter(Boolean)
    .join(" ");
}

function getCandidateCorpus(caseItem = {}) {
  return [
    caseItem.title,
    caseItem.source_title,
    caseItem.raw_text,
    caseItem.rumor_claim,
    caseItem.correct_statement,
    caseItem.plain_language_summary,
    getEvidencePointsText(caseItem)
  ].map(cleanText).filter(Boolean).join(" ").toLowerCase();
}

function emptyScoreBreakdown() {
  return {
    title_matches: [],
    source_title_matches: [],
    claim_matches: [],
    evidence_excerpt_matches: [],
    raw_text_matches: [],
    summary_matches: []
  };
}

function uniquePush(target, value) {
  const text = cleanText(value).toLowerCase();
  if (!text || STOP_TERMS.has(text) || target.includes(text)) return;
  target.push(text);
}

function extractChineseTerms(text, terms) {
  const segments = cleanText(text).match(/[\p{Script=Han}]{2,}/gu) ?? [];

  for (const segment of segments) {
    if (segment.length <= 6) uniquePush(terms, segment);

    for (const size of [2, 3, 4]) {
      for (let index = 0; index <= segment.length - size; index += 1) {
        uniquePush(terms, segment.slice(index, index + size));
      }
    }
  }
}

function extractLatinTerms(text, terms) {
  const words = cleanText(text).toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? [];
  for (const word of words) uniquePush(terms, word);
}

function pickSourceExcerpt(caseItem = {}, matchedTerms = []) {
  const evidencePoints = Array.isArray(caseItem.evidence_points) ? caseItem.evidence_points : [];
  const evidenceExcerpt = evidencePoints
    .map((point) => point?.source_excerpt || point?.claim)
    .find((value) => {
      const text = cleanText(value).toLowerCase();
      return text && matchedTerms.some((term) => text.includes(term));
    });

  return compactText(
    evidenceExcerpt ||
    evidencePoints.find((point) => cleanText(point?.source_excerpt))?.source_excerpt ||
    caseItem.raw_text ||
    caseItem.plain_language_summary ||
    caseItem.correct_statement ||
    caseItem.title
  );
}

function matchTermsInText(terms = [], text = "") {
  const haystack = cleanText(text).toLowerCase();
  if (!haystack) return [];
  return terms.filter((term) => haystack.includes(term));
}

function getScoreBreakdown(terms = [], caseItem = {}) {
  const evidenceText = getEvidencePointsText(caseItem);
  return {
    title_matches: matchTermsInText(terms, caseItem.title),
    source_title_matches: matchTermsInText(terms, caseItem.source_title),
    claim_matches: matchTermsInText(terms, [
      caseItem.rumor_claim,
      caseItem.correct_statement
    ].map(cleanText).filter(Boolean).join(" ")),
    evidence_excerpt_matches: matchTermsInText(terms, evidenceText),
    raw_text_matches: matchTermsInText(terms, caseItem.raw_text),
    summary_matches: matchTermsInText(terms, caseItem.plain_language_summary)
  };
}

function uniqueTermsFromBreakdown(breakdown = {}) {
  return [...new Set(Object.values(breakdown).flat().map(cleanText).filter(Boolean))];
}

function scoreFromBreakdown(breakdown = {}) {
  const weights = {
    title_matches: 4,
    source_title_matches: 4,
    claim_matches: 3,
    evidence_excerpt_matches: 5,
    raw_text_matches: 2,
    summary_matches: 2
  };

  return Object.entries(weights).reduce((total, [key, weight]) => {
    const terms = Array.isArray(breakdown[key]) ? breakdown[key] : [];
    return total + terms.reduce((subtotal, term) => subtotal + Math.max(1, Math.min(term.length, 6)) * weight, 0);
  }, 0);
}

export function getAuthorityEvidenceCases(cases = []) {
  return (Array.isArray(cases) ? cases : []).filter((caseItem) => (
    caseItem?.source_status === VERIFIED_STATUS &&
    cleanText(caseItem.source_name) &&
    cleanText(caseItem.source_url) &&
    hasUsableEvidence(caseItem)
  ));
}

export function extractSearchTerms(text = "", options = {}) {
  const limit = Number.isFinite(options.limit) ? options.limit : 20;
  const terms = [];

  extractChineseTerms(text, terms);
  extractLatinTerms(text, terms);

  return terms
    .filter((term) => term.length >= 2)
    .slice(0, limit);
}

export function scoreEvidenceCandidate(queryText = "", caseItem = {}) {
  if (caseItem?.source_status !== VERIFIED_STATUS) {
    return {
      case_id: caseItem.id ?? "",
      score: 0,
      matched_terms: [],
      score_breakdown: emptyScoreBreakdown(),
      source_name: caseItem.source_name ?? "",
      source_url: caseItem.source_url ?? "",
      source_title: caseItem.source_title ?? caseItem.title ?? "",
      source_excerpt: "",
      source_status: caseItem.source_status ?? ""
    };
  }

  const terms = extractSearchTerms(queryText, { limit: 30 });
  const breakdown = getScoreBreakdown(terms, caseItem);
  const matchedTerms = uniqueTermsFromBreakdown(breakdown);
  const score = scoreFromBreakdown(breakdown);

  return {
    case_id: caseItem.id ?? "",
    score,
    matched_terms: matchedTerms,
    score_breakdown: breakdown,
    source_name: caseItem.source_name ?? "",
    source_url: caseItem.source_url ?? "",
    source_title: caseItem.source_title ?? caseItem.title ?? "",
    source_excerpt: pickSourceExcerpt(caseItem, matchedTerms),
    source_status: VERIFIED_STATUS
  };
}

export function summarizeEvidenceCandidate(candidate = {}) {
  const sourceStatus = cleanText(candidate.source_status);
  const caseId = cleanText(candidate.case_id ?? candidate.id ?? "");

  if (sourceStatus !== VERIFIED_STATUS) {
    return [
      "No verified evidence candidate is available",
      caseId ? `for ${caseId}` : "",
      `candidate source_status is ${sourceStatus || "unknown"}, so it must not be treated as authority evidence.`
    ].filter(Boolean).join("; ");
  }

  const sourceName = cleanText(candidate.source_name) || "unknown source";
  const matchedTerms = (Array.isArray(candidate.matched_terms) ? candidate.matched_terms : [])
    .map(cleanText)
    .filter(Boolean)
    .slice(0, 5);
  const sourceExcerpt = compactText(candidate.source_excerpt, 160) || "no excerpt";
  const breakdown = candidate.score_breakdown ?? {};
  const scoreSignals = [
    Array.isArray(breakdown.title_matches) && breakdown.title_matches.length ? `title ${breakdown.title_matches.slice(0, 3).join(", ")}` : "",
    Array.isArray(breakdown.source_title_matches) && breakdown.source_title_matches.length ? `source title ${breakdown.source_title_matches.slice(0, 3).join(", ")}` : "",
    Array.isArray(breakdown.claim_matches) && breakdown.claim_matches.length ? `claim ${breakdown.claim_matches.slice(0, 3).join(", ")}` : "",
    Array.isArray(breakdown.evidence_excerpt_matches) && breakdown.evidence_excerpt_matches.length ? `evidence excerpt ${breakdown.evidence_excerpt_matches.slice(0, 3).join(", ")}` : ""
  ].filter(Boolean).join(" | ") || "none";

  return [
    `Matched verified case ${caseId || "unknown"} from ${sourceName}`,
    `matched terms: ${matchedTerms.length ? matchedTerms.join(", ") : "none"}`,
    `score signals: ${scoreSignals}`,
    `excerpt: ${sourceExcerpt}.`,
    "This is retrieval assistance only, not an automatic truth judgment; the pending user article remains non-authoritative and needs human review."
  ].join("; ");
}

export function findEvidenceCandidates(queryText = "", cases = [], options = {}) {
  const limit = Number.isFinite(options.limit) ? options.limit : 3;
  const minScore = Number.isFinite(options.minScore) ? options.minScore : 2;

  return getAuthorityEvidenceCases(cases)
    .map((caseItem) => scoreEvidenceCandidate(queryText, caseItem))
    .filter((candidate) => candidate.score >= minScore && candidate.matched_terms.length > 0)
    .sort((a, b) => b.score - a.score || a.case_id.localeCompare(b.case_id))
    .slice(0, limit);
}
