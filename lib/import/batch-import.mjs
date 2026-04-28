import { fetchArticleHtml } from "./article-fetcher.mjs";
import { parseArticleHtml } from "./article-parser.mjs";
import { buildUrlCaseDraft } from "./case-draft-builder.mjs";
import { validateImportUrl } from "./url-safety.mjs";

export const maxBatchImportUrls = 10;

function normalizeInputUrls(payload = {}) {
  const input = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.urls)
      ? payload.urls
      : String(payload.urls ?? payload.text ?? "")
        .split(/\r?\n/);

  const seen = new Set();
  const unique = [];
  let totalInput = 0;
  let skippedDuplicates = 0;

  for (const item of input) {
    const value = String(item ?? "").trim();
    if (!value) continue;
    totalInput += 1;
    if (seen.has(value)) {
      skippedDuplicates += 1;
      continue;
    }
    seen.add(value);
    unique.push(value);
  }

  return {
    urls: unique.slice(0, maxBatchImportUrls),
    total_input: totalInput,
    unique_input: unique.length,
    skipped_duplicates: skippedDuplicates,
    truncated: unique.length > maxBatchImportUrls,
    limit: maxBatchImportUrls
  };
}

function failedItem(inputUrl, failure) {
  return {
    input_url: inputUrl,
    ok: false,
    error: failure.error ?? {
      code: "parse_failed",
      message: "URL import failed."
    }
  };
}

export async function importUrlItem(inputUrl, options = {}) {
  const validated = validateImportUrl(inputUrl);
  if (!validated.ok) return failedItem(inputUrl, validated);

  const fetched = await fetchArticleHtml(validated.url, {
    fetchImpl: options.fetchImpl,
    maxBytes: options.maxBytes,
    timeoutMs: options.timeoutMs,
    maxRedirects: options.maxRedirects
  });
  if (!fetched.ok) return failedItem(inputUrl, fetched);

  const parsed = parseArticleHtml(fetched.html, {
    url: fetched.url ?? validated.url,
    domain: fetched.domain ?? validated.domain
  });
  if (!parsed.ok) return failedItem(inputUrl, parsed);

  return {
    input_url: inputUrl,
    ok: true,
    source: parsed.source,
    case_draft: buildUrlCaseDraft(parsed.source)
  };
}

export async function importUrls(payload = {}, options = {}) {
  const normalized = normalizeInputUrls(payload);
  const results = [];

  for (const inputUrl of normalized.urls) {
    results.push(await importUrlItem(inputUrl, options));
  }

  return {
    ok: true,
    limit: normalized.limit,
    total_input: normalized.total_input,
    unique_input: normalized.unique_input,
    skipped_duplicates: normalized.skipped_duplicates,
    truncated: normalized.truncated,
    results
  };
}
