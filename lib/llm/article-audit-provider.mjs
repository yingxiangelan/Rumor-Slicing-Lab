import { readFile } from "node:fs/promises";

import {
  findEvidenceCandidates,
  summarizeEvidenceCandidate
} from "../../src/core/evidence-retrieval.js";
import { validateArticleAuditResult } from "../schema/article-audit-schema.mjs";
import {
  extractOpenAiCompatibleSliceText,
  parseOpenAiCompatibleSliceJson,
  validateOpenAiCompatibleLlmBaseUrl
} from "./openai-compatible-provider.mjs";
import { addLlmRun, createRunId } from "./run-log.mjs";

export const ARTICLE_AUDIT_SYSTEM_PROMPT = `You are Rumor Slice Lab AI's claim-level evidence audit assistant.
You are not a truth judge and must not label an entire article true or false.
Your job is to split one source article into multiple checkable claims and audit each claim against the provided source material.

Rules:
1. Only use the provided article text, source metadata, and explicitly provided evidence context.
2. Do not use model common sense to complete missing facts.
3. Keep the original quote for every claim.
4. If evidence is insufficient, mark the claim evidence_status as insufficient or out_of_scope.
5. Do not turn screenshots, OCR text, or user input into authoritative evidence.
6. Do not invent institutions, experts, dates, statistics, experiments, source URLs, or evidence.
7. supported, contradicted, or misleading claims must include traceable evidence_points from the input source material.
8. All outputs are drafts and must set needs_human_review to true at article and claim level.
9. Every claim object must include all required fields, especially confidence_notes. If evidence is limited, write a short limitation note instead of omitting the field.
10. Output valid JSON only; do not wrap it in Markdown.`;

function providerName(env = process.env) {
  return (env.LLM_PROVIDER || "mock").trim().toLowerCase() || "mock";
}

function providerModel(selectedProvider, env = process.env) {
  if (selectedProvider === "openai_compatible") return env.OPENAI_COMPATIBLE_MODEL || "unconfigured";
  if (selectedProvider === "openai") return env.OPENAI_MODEL || "unconfigured";
  return "mock";
}

function providerError(provider, code, message, model = "unknown", prompt = null, rawModelOutput = "") {
  return {
    ok: false,
    provider,
    model,
    prompt,
    rawModelOutput,
    error: { code, message }
  };
}

function safeText(value = "", maxLength = 1200) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}...`;
}

function sourceExcerpt(caseItem = {}) {
  const raw = String(caseItem.raw_text ?? "").trim();
  if (raw) return safeText(raw, 600);
  return safeText(caseItem.plain_language_summary ?? caseItem.title ?? "", 600);
}

function splitCandidateQuotes(caseItem = {}) {
  const raw = String(caseItem.raw_text ?? "").trim();
  const title = String(caseItem.title ?? "").trim();
  const sentences = raw
    .split(/(?<=[。！？!?])\s+|\r?\n+/)
    .map((text) => safeText(text, 180))
    .filter((text) => text.length >= 8);
  const quotes = [title, ...sentences].filter(Boolean);
  while (quotes.length < 3) {
    quotes.push(quotes[quotes.length - 1] || "Source material needs additional claim extraction.");
  }
  return quotes.slice(0, 3);
}

function makeAuditId(articleId = "case") {
  return `audit_${String(articleId).replace(/[^A-Za-z0-9_-]+/g, "_")}_${Date.now()}`;
}

const defaultEvidenceCasesUrl = new URL("../../data/mock-cases.json", import.meta.url);
let defaultEvidenceCasesCache = null;

async function loadDefaultEvidenceCases() {
  if (defaultEvidenceCasesCache) return defaultEvidenceCasesCache;

  try {
    const text = await readFile(defaultEvidenceCasesUrl, "utf8");
    const parsed = JSON.parse(text);
    defaultEvidenceCasesCache = Array.isArray(parsed) ? parsed : [];
  } catch {
    defaultEvidenceCasesCache = [];
  }

  return defaultEvidenceCasesCache;
}

async function resolveEvidenceCases(options = {}) {
  if (Array.isArray(options.evidenceCases)) return options.evidenceCases;
  if (Array.isArray(options.cases)) return options.cases;
  return loadDefaultEvidenceCases();
}

function buildEvidenceQuery(caseItem = {}) {
  return [
    caseItem.title,
    caseItem.source_title,
    caseItem.raw_text,
    caseItem.rumor_claim,
    caseItem.plain_language_summary
  ].map((value) => String(value ?? "").trim()).filter(Boolean).join(" ");
}

function candidateToEvidencePoint(candidate = {}) {
  return {
    source_name: candidate.source_name ?? "",
    source_url: candidate.source_url ?? "",
    source_excerpt: candidate.source_excerpt ?? "",
    support_level: candidate.score >= 10 ? "medium" : "weak"
  };
}

export function buildArticleAuditPrompt(caseItem = {}) {
  const user = `Please audit the following article at claim level.

Source metadata:
- article_id: ${caseItem.id ?? ""}
- title: ${caseItem.title ?? ""}
- source_name: ${caseItem.source_name ?? ""}
- source_url: ${caseItem.source_url ?? ""}
- published_at: ${caseItem.published_at ?? ""}
- source_status: ${caseItem.source_status ?? ""}
- needs_human_review: ${caseItem.needs_human_review ?? true}

Article text:
${caseItem.raw_text ?? ""}

Output JSON schema:
{
  "status": "completed | skipped | failed",
  "article_id": "",
  "audit_id": "",
  "provider": "",
  "model": "",
  "evidence_sufficiency": "sufficient | partial | insufficient",
  "article_claims": [
    {
      "id": "claim_001",
      "original_quote": "",
      "normalized_claim": "",
      "location": "title | paragraph 1 | paragraph 2 | image text | OCR text",
      "claim_type": "fact | causality | health_advice | data_citation | authority_claim | risk_warning | other",
      "evidence_status": "supported | contradicted | misleading | insufficient | out_of_scope",
      "issue_types": ["夸大风险 | 缺少条件 | 断章取义 | 伪装权威 | 以偏概全 | 混淆相关与因果 | 旧信息新说 | 来源不明 | 证据需追溯 | 表达范围需人工复核"],
      "evidence_points": [
        {
          "source_name": "",
          "source_url": "",
          "source_excerpt": "",
          "support_level": "strong | medium | weak"
        }
      ],
      "reasoning": "",
      "confidence_notes": "Required. Explain evidence limits and why human review remains necessary.",
      "needs_human_review": true
    }
  ],
  "overall_assessment": {
    "risk_level": "low | medium | high | unknown",
    "summary": "",
    "main_issue_types": [],
    "cannot_determine": []
  },
  "needs_human_review": true
}`;

  return {
    system: ARTICLE_AUDIT_SYSTEM_PROMPT,
    user
  };
}

export async function runMockArticleAuditProvider(caseItem = {}, options = {}) {
  const prompt = buildArticleAuditPrompt(caseItem);
  const quotes = splitCandidateQuotes(caseItem);
  const existingEvidencePoint = Array.isArray(caseItem.evidence_points) ? caseItem.evidence_points[0] : null;
  const evidenceCases = await resolveEvidenceCases(options);
  const localEvidenceCandidates = caseItem.source_status === "verified"
    ? []
    : findEvidenceCandidates(buildEvidenceQuery(caseItem), evidenceCases, { limit: 3, minScore: 2 });
  const localEvidencePoint = localEvidenceCandidates[0] ? candidateToEvidencePoint(localEvidenceCandidates[0]) : null;
  const localEvidenceSummary = localEvidenceCandidates[0]
    ? summarizeEvidenceCandidate(localEvidenceCandidates[0])
    : "";
  const evidenceSource = {
    source_name: caseItem.source_name ?? "演示来源",
    source_url: caseItem.source_url ?? "",
    source_excerpt: existingEvidencePoint?.source_excerpt || sourceExcerpt(caseItem),
    support_level: existingEvidencePoint?.support_level || (caseItem.source_status === "verified" ? "medium" : "weak")
  };
  const hasAuthorityContext = caseItem.source_status === "verified";
  const hasLocalAuthorityCandidate = Boolean(localEvidencePoint);
  const sufficiency = hasAuthorityContext || hasLocalAuthorityCandidate ? "partial" : "insufficient";
  const firstClaimEvidencePoints = hasAuthorityContext
    ? [evidenceSource]
    : (hasLocalAuthorityCandidate ? [localEvidencePoint] : []);
  const firstClaimStatus = hasAuthorityContext ? "supported" : "insufficient";
  const firstClaimReasoning = hasAuthorityContext
    ? "The mock audit keeps the claim tied to the imported source and does not decide the whole article true or false."
    : (hasLocalAuthorityCandidate
      ? `A local verified evidence candidate matched this pending article. ${localEvidenceSummary}`
      : "The local authority evidence library did not match enough traceable evidence for this pending article claim.");
  const firstClaimConfidence = hasAuthorityContext
    ? "Mock article audit draft; a human reviewer must verify quote location and evidence."
    : (hasLocalAuthorityCandidate
      ? `${localEvidenceSummary} The matched excerpt is only a reference candidate; keep this claim insufficient until a human reviewer verifies applicability.`
      : "当前本地权威证据库未匹配到足够证据；该主张必须保持 insufficient，并需要人工复核。");

  const parsedResult = {
    status: "completed",
    article_id: caseItem.id ?? "",
    audit_id: makeAuditId(caseItem.id),
    provider: "mock",
    model: "mock",
    evidence_sufficiency: sufficiency,
    article_claims: [
      {
        id: "claim_001",
        original_quote: quotes[0],
        normalized_claim: "The title or lead contains a checkable claim that should be traced to the source article.",
        location: "title",
        claim_type: "fact",
        evidence_status: firstClaimStatus,
        issue_types: hasAuthorityContext ? ["证据需追溯", "表达范围需人工复核"] : ["来源待核对"],
        evidence_points: firstClaimEvidencePoints,
        reasoning: firstClaimReasoning,
        confidence_notes: firstClaimConfidence,
        needs_human_review: true
      },
      {
        id: "claim_002",
        original_quote: quotes[1],
        normalized_claim: "The article includes a claim that may need condition or scope checks.",
        location: "paragraph 1",
        claim_type: "causality",
        evidence_status: "insufficient",
        issue_types: ["条件需确认", "证据需追溯"],
        evidence_points: [],
        reasoning: "The available article material is not enough to support a stronger conclusion for this claim.",
        confidence_notes: "Evidence is insufficient; do not generate a final refutation from this claim alone.",
        needs_human_review: true
      },
      {
        id: "claim_003",
        original_quote: quotes[2],
        normalized_claim: "The article wording or source framing should be checked against the traceable source before public use.",
        location: "paragraph 2",
        claim_type: "other",
        evidence_status: "insufficient",
        issue_types: ["来源待核对", "表达范围需人工复核"],
        evidence_points: [],
        reasoning: "The mock audit keeps this as a review prompt only. It does not claim the article is misleading without explicit evidence.",
        confidence_notes: "Mock article audit only demonstrates claim decomposition; no conclusion-type issue is asserted here.",
        needs_human_review: true
      }
    ],
    overall_assessment: {
      risk_level: "medium",
      summary: "The article should be reviewed claim by claim. Several claims need source tracing, scope checks, and human review before public use.",
      main_issue_types: ["来源待核对", "条件需确认", "证据需追溯"],
      cannot_determine: ["Claims without clear source excerpts should remain insufficient until reviewed."]
    },
    needs_human_review: true
  };

  return {
    ok: true,
    provider: "mock",
    model: "mock",
    prompt,
    rawModelOutput: JSON.stringify(parsedResult, null, 2),
    parsedResult
  };
}

function redactSecrets(value = "", secrets = []) {
  let output = String(value ?? "");
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join("[redacted]");
  }
  return output.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]");
}

export async function runOpenAiCompatibleArticleAuditProvider(caseItem = {}, options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const prompt = buildArticleAuditPrompt(caseItem);
  const baseValidation = validateOpenAiCompatibleLlmBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL, env);
  const model = String(env.OPENAI_COMPATIBLE_MODEL ?? "").trim();
  const apiKey = String(env.OPENAI_COMPATIBLE_API_KEY ?? "").trim();

  if (!baseValidation.ok) {
    return providerError("openai_compatible", baseValidation.error.code, baseValidation.error.message, model || "unconfigured", prompt);
  }
  if (!apiKey) {
    return providerError("openai_compatible", "missing_api_key", "OpenAI-compatible API key is not configured.", model || "unconfigured", prompt);
  }
  if (!model) {
    return providerError("openai_compatible", "missing_model", "OpenAI-compatible model is not configured.", "unconfigured", prompt);
  }
  if (typeof fetchImpl !== "function") {
    return providerError("openai_compatible", "provider_error", "Current Node runtime does not provide fetch.", model, prompt);
  }

  const response = await fetchImpl(`${baseValidation.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user }
      ],
      response_format: { type: "json_object" },
      max_tokens: 4096,
      temperature: 0
    })
  });

  const responseText = redactSecrets(await response.text(), [apiKey]);
  if (!response.ok) {
    return providerError("openai_compatible", "provider_error", `OpenAI-compatible API returned ${response.status}.`, model, prompt, responseText);
  }

  let responseJson;
  try {
    responseJson = JSON.parse(responseText);
  } catch {
    return providerError("openai_compatible", "invalid_json", "OpenAI-compatible API response is not valid JSON.", model, prompt, responseText);
  }

  const rawModelOutput = redactSecrets(extractOpenAiCompatibleSliceText(responseJson), [apiKey]);
  const parsed = parseOpenAiCompatibleSliceJson(rawModelOutput);
  if (!parsed.ok) {
    return providerError("openai_compatible", parsed.error.code, parsed.error.message, model, prompt, rawModelOutput);
  }

  return {
    ok: true,
    provider: "openai_compatible",
    model,
    prompt,
    rawModelOutput,
    parsedResult: parsed.value
  };
}

function errorResponse({ provider, model = "unknown", runId, error, validation }) {
  return {
    ok: false,
    provider,
    model,
    run_id: runId,
    error,
    validation: validation ?? {
      valid: false,
      errors: [error],
      warnings: []
    }
  };
}

function providerRunner(selectedProvider) {
  if (selectedProvider === "openai_compatible") return runOpenAiCompatibleArticleAuditProvider;
  if (selectedProvider === "mock") return runMockArticleAuditProvider;
  return null;
}

export async function runArticleAudit(caseItem = {}, options = {}) {
  const env = options.env ?? process.env;
  const selectedProvider = providerName(env);
  const runId = createRunId();
  const createdAt = new Date().toISOString();
  const runner = providerRunner(selectedProvider);

  let providerRun;
  if (!caseItem?.id) {
    providerRun = providerError(selectedProvider, "invalid_payload", "case.id is required for article audit.", providerModel(selectedProvider, env));
  } else if (!runner) {
    providerRun = providerError(
      selectedProvider,
      "provider_error",
      "Article audit currently supports mock and openai_compatible providers only.",
      providerModel(selectedProvider, env),
      buildArticleAuditPrompt(caseItem)
    );
  } else {
    try {
      providerRun = await runner(caseItem, options);
    } catch (error) {
      providerRun = providerError(
        selectedProvider,
        "provider_error",
        error?.message || "Article audit provider call failed.",
        providerModel(selectedProvider, env),
        buildArticleAuditPrompt(caseItem)
      );
    }
  }

  if (providerRun.ok === false) {
    const response = errorResponse({
      provider: providerRun.provider,
      model: providerRun.model,
      runId,
      error: providerRun.error
    });

    addLlmRun({
      run_id: runId,
      type: "article_audit",
      provider: response.provider,
      model: response.model,
      created_at: createdAt,
      caseItem,
      prompt: providerRun.prompt,
      rawModelOutput: providerRun.rawModelOutput,
      parsedResult: null,
      validation: response.validation,
      error: response.error
    });

    return response;
  }

  const validation = validateArticleAuditResult(providerRun.parsedResult);
  if (!validation.valid) {
    const response = errorResponse({
      provider: providerRun.provider,
      model: providerRun.model,
      runId,
      error: {
        code: "schema_error",
        message: "Article audit output did not pass JSON schema validation."
      },
      validation
    });

    addLlmRun({
      run_id: runId,
      type: "article_audit",
      provider: response.provider,
      model: response.model,
      created_at: createdAt,
      caseItem,
      prompt: providerRun.prompt,
      rawModelOutput: providerRun.rawModelOutput,
      parsedResult: providerRun.parsedResult,
      validation,
      error: response.error
    });

    return response;
  }

  const response = {
    ok: true,
    provider: providerRun.provider,
    model: providerRun.model,
    run_id: runId,
    result: {
      ...providerRun.parsedResult,
      article_id: providerRun.parsedResult.article_id || caseItem.id,
      provider: providerRun.provider,
      model: providerRun.model,
      needs_human_review: true
    },
    validation
  };

  addLlmRun({
    run_id: runId,
    type: "article_audit",
    provider: response.provider,
    model: response.model,
    created_at: createdAt,
    caseItem,
    prompt: providerRun.prompt,
    rawModelOutput: providerRun.rawModelOutput,
    parsedResult: response.result,
    validation,
    error: null
  });

  return response;
}
