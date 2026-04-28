import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runArticleAudit } from "../lib/llm/article-audit-provider.mjs";
import { getRecentLlmRuns } from "../lib/llm/run-log.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const dataPath = join(rootDir, "data", "mock-cases.json");

function pickVerifiedCase(cases = []) {
  return cases.find((item) => item.source_status === "verified") ?? cases[0];
}

function makeEnv() {
  return {
    ...process.env,
    LLM_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "anything",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  };
}

function redact(value, env) {
  const json = JSON.stringify(value, null, 2);
  const secret = String(env.OPENAI_COMPATIBLE_API_KEY ?? "");
  if (!secret || secret === "anything") return json;
  return json.split(secret).join("[redacted]");
}

function summarizeRunLog(runId) {
  const run = getRecentLlmRuns(10).find((item) => item.run_id === runId);
  if (!run) return null;

  return {
    run_id: run.run_id,
    type: run.type,
    provider: run.provider,
    model: run.model,
    created_at: run.created_at,
    input: run.input,
    raw_model_output_summary: String(run.raw_model_output ?? "").slice(0, 500),
    validation: run.validation,
    error: run.error
  };
}

function getNextStep(payload = {}) {
  const errorCode = payload.error?.code ?? payload.validation?.errors?.[0]?.code ?? "";
  if (["provider_error", "request_error", "missing_api_key", "missing_base_url", "missing_model"].includes(errorCode)) {
    return "Start the local 4142 OpenAI-compatible proxy and verify text chat first; do not fallback to mock.";
  }
  if (payload.ok && payload.validation?.valid === true) {
    return "Open the browser audit page and trigger generation to create a page-visible article_audit run.";
  }
  return "Use validation errors and raw output to tune the prompt; do not loosen Grounded Evidence or needs_human_review rules.";
}

async function main() {
  const env = makeEnv();
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const sourceCase = pickVerifiedCase(cases);
  const caseItem = {
    ...sourceCase,
    needs_human_review: true
  };

  if (!caseItem?.id) {
    throw new Error("No local case is available for article-audit verification.");
  }

  const payload = await runArticleAudit(caseItem, { env });
  const claims = Array.isArray(payload.result?.article_claims) ? payload.result.article_claims : [];
  const summary = {
    ok: payload.ok,
    provider: payload.provider,
    model: payload.model,
    run_id: payload.run_id,
    case: {
      id: caseItem.id,
      title: caseItem.title,
      source_name: caseItem.source_name,
      source_url: caseItem.source_url,
      source_status: caseItem.source_status
    },
    validation: payload.validation,
    validation_errors: payload.validation?.errors ?? [],
    evidence_sufficiency: payload.result?.evidence_sufficiency ?? "",
    claims: claims.length,
    article_claims_count: claims.length,
    all_claims_need_human_review: claims.length ? claims.every((claim) => claim.needs_human_review === true) : false,
    needs_human_review: payload.result?.needs_human_review ?? true,
    error: payload.error ?? null,
    run_log: summarizeRunLog(payload.run_id),
    next_step: getNextStep(payload)
  };

  console.log(redact(summary, env));

  if (!payload.ok || payload.validation?.valid !== true) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    provider: "openai_compatible",
    model: "gemini-3-flash-preview",
    error: {
      code: "verification_failed",
      message: error?.message ?? "Local LLM article-audit verification failed."
    },
    next_step: "Start the local 4142 OpenAI-compatible proxy, then rerun. Do not fallback to mock."
  }, null, 2));
  process.exitCode = 1;
});
