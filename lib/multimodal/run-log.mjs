const runs = [];
const maxRuns = 50;

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function sanitizeError(error) {
  if (!error) return null;
  return {
    code: error.code ?? "provider_error",
    message: error.message ?? "Multimodal provider failed."
  };
}

function sanitizeContext(context = {}) {
  return {
    source_name: context.source_name ?? "",
    source_url: context.source_url ?? "",
    published_at: context.published_at ?? "",
    title: context.title ?? "",
    article_excerpt: context.article_excerpt ?? "",
    ocr_text: context.ocr_text ?? ""
  };
}

export function createMultimodalRunId() {
  return `multimodal_run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function addMultimodalRun(entry) {
  const safeEntry = {
    run_id: entry.run_id,
    provider: entry.provider,
    model: entry.model,
    created_at: entry.created_at ?? new Date().toISOString(),
    image: clone(entry.imageMeta),
    context: sanitizeContext(entry.context),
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

export function getRecentMultimodalRuns(limit = 20) {
  return runs.slice(0, limit).map((run) => clone(run));
}

export function clearMultimodalRuns() {
  runs.length = 0;
}
