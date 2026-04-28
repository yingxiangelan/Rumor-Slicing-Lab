const runs = [];
const maxRuns = 50;

function sanitizeCaseInput(caseItem = {}) {
  return {
    id: caseItem.id ?? "",
    title: caseItem.title ?? "",
    source_name: caseItem.source_name ?? "",
    source_url: caseItem.source_url ?? "",
    source_status: caseItem.source_status ?? "",
    needs_human_review: caseItem.needs_human_review ?? true
  };
}

function sanitizeError(error) {
  if (!error) return null;
  return {
    code: error.code ?? "provider_error",
    message: error.message ?? "LLM 调用失败"
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

export function createRunId() {
  return `llm_run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function addLlmRun(entry) {
  const safeEntry = {
    run_id: entry.run_id,
    type: entry.type ?? "slice",
    provider: entry.provider,
    model: entry.model,
    created_at: entry.created_at ?? new Date().toISOString(),
    input: sanitizeCaseInput(entry.caseItem),
    prompt: clone(entry.prompt),
    raw_model_output: entry.rawModelOutput ?? "",
    parsed_result: clone(entry.parsedResult),
    validation: clone(entry.validation),
    error: sanitizeError(entry.error)
  };

  runs.unshift(safeEntry);
  if (runs.length > maxRuns) runs.length = maxRuns;
  return safeEntry;
}

export function getRecentLlmRuns(limit = 20) {
  return runs.slice(0, limit).map((run) => clone(run));
}

export function clearLlmRuns() {
  runs.length = 0;
}
