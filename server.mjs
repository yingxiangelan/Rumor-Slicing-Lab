import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";
import { importUrlItem, importUrls } from "./lib/import/batch-import.mjs";
import { runArticleAudit } from "./lib/llm/article-audit-provider.mjs";
import { runOpenAiCompatibleLlmDiagnostics } from "./lib/llm/openai-compatible-diagnostics.mjs";
import { getLlmProviderConfig, runSlice } from "./lib/llm/provider.mjs";
import { getRecentLlmRuns } from "./lib/llm/run-log.mjs";
import { runOpenAiCompatibleDiagnostics } from "./lib/multimodal/openai-compatible-diagnostics.mjs";
import { getMultimodalProviderConfig, runMultimodalAnalysis } from "./lib/multimodal/provider.mjs";
import { getRecentMultimodalRuns } from "./lib/multimodal/run-log.mjs";
import { createLocalStore } from "./lib/storage/local-store.mjs";
import { resolvePublicPath } from "./lib/static-server.mjs";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8"
};

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

function getCasePayload(payload = {}) {
  return payload.case ?? payload.caseItem ?? payload;
}

function getPathId(pathname, prefix) {
  if (!pathname.startsWith(prefix)) return "";
  return decodeURIComponent(pathname.slice(prefix.length));
}

function getStoragePayload(payload = {}, ...keys) {
  for (const key of keys) {
    if (payload[key] !== undefined) return payload[key];
  }
  return payload;
}

function sendStorageFailure(response, error, fallbackCode = "storage_error") {
  sendJson(response, 200, {
    ok: false,
    error: {
      code: error?.code ?? fallbackCode,
      message: error?.message ?? "Runtime state storage failed."
    }
  });
}

async function readMockCases(root) {
  try {
    const raw = await readFile(`${root}/data/mock-cases.json`, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function importUrl(payload, options = {}) {
  const result = await importUrlItem(payload?.url, options);
  if (!result.ok) {
    return {
      ok: false,
      error: result.error
    };
  }

  return {
    ok: true,
    source: result.source,
    case_draft: result.case_draft
  };
}

export function createRequestHandler(options = {}) {
  const root = options.rootDir ?? process.cwd();
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl;
  const storage = options.storage ?? createLocalStore({ rootDir: root });

  return async function handleRequest(request, response) {
    const url = new URL(request.url ?? "/", "http://localhost");

    if (url.pathname === "/api/state") {
      if (request.method !== "GET") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "GET /api/state only"
          }
        });
        return;
      }

      const state = await storage.readState();
      sendJson(response, 200, { ok: true, state });
      return;
    }

    if (url.pathname === "/api/state/case" || url.pathname.startsWith("/api/state/case/")) {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/state/case only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const idFromPath = getPathId(url.pathname, "/api/state/case/");
        const caseItem = {
          ...getStoragePayload(payload, "case", "caseItem"),
          ...(idFromPath ? { id: idFromPath } : {})
        };

        if (!caseItem.id) {
          sendJson(response, 200, {
            ok: false,
            error: {
              code: "invalid_payload",
              message: "case.id is required"
            }
          });
          return;
        }

        const state = await storage.saveCase(caseItem);
        sendJson(response, 200, { ok: true, state });
      } catch (error) {
        sendStorageFailure(response, error);
      }
      return;
    }

    if (url.pathname.startsWith("/api/state/slice-run/")) {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/state/slice-run/:id only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const caseId = getPathId(url.pathname, "/api/state/slice-run/");
        const state = await storage.saveSliceRun(caseId, getStoragePayload(payload, "payload", "slice_run", "sliceRun"));
        sendJson(response, 200, { ok: true, state });
      } catch (error) {
        sendStorageFailure(response, error, "invalid_payload");
      }
      return;
    }

    if (url.pathname.startsWith("/api/state/card-draft/")) {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/state/card-draft/:id only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const caseId = getPathId(url.pathname, "/api/state/card-draft/");
        const state = await storage.saveCardDraft(caseId, getStoragePayload(payload, "draft", "card_draft", "cardDraft"));
        sendJson(response, 200, { ok: true, state });
      } catch (error) {
        sendStorageFailure(response, error, "invalid_payload");
      }
      return;
    }

    if (url.pathname.startsWith("/api/state/article-audit/")) {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/state/article-audit/:id only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const caseId = getPathId(url.pathname, "/api/state/article-audit/");
        const state = await storage.saveArticleAudit(caseId, getStoragePayload(payload, "audit", "article_audit", "payload"));
        sendJson(response, 200, { ok: true, state });
      } catch (error) {
        sendStorageFailure(response, error, "invalid_payload");
      }
      return;
    }

    if (url.pathname.startsWith("/api/state/article-audit-review/")) {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/state/article-audit-review/:id only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const caseId = getPathId(url.pathname, "/api/state/article-audit-review/");
        const state = await storage.saveArticleAuditReview(caseId, getStoragePayload(payload, "reviews", "article_audit_reviews", "payload"));
        sendJson(response, 200, { ok: true, state });
      } catch (error) {
        sendStorageFailure(response, error, "invalid_payload");
      }
      return;
    }

    if (url.pathname.startsWith("/api/state/review/")) {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/state/review/:id only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const caseId = getPathId(url.pathname, "/api/state/review/");
        const state = await storage.saveReview(caseId, {
          review: payload.review ?? {},
          needs_human_review: payload.needs_human_review
        });
        sendJson(response, 200, { ok: true, state });
      } catch (error) {
        sendStorageFailure(response, error, error?.code === "not_found" ? "not_found" : "invalid_payload");
      }
      return;
    }

    if (url.pathname === "/api/import-urls") {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/import-urls only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const result = await importUrls(payload, { fetchImpl });
        sendJson(response, 200, result);
      } catch (error) {
        sendJson(response, 200, {
          ok: false,
          error: {
            code: "parse_failed",
            message: error?.message ?? "Batch URL import failed."
          }
        });
      }
      return;
    }

    if (url.pathname === "/api/import-url") {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/import-url only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const result = await importUrl(payload, { fetchImpl });
        sendJson(response, 200, result);
      } catch {
        sendJson(response, 200, {
          ok: false,
          error: {
            code: "parse_failed",
            message: "URL 导入解析失败，请人工核对或改用手动录入。"
          }
        });
      }
      return;
    }

    if (url.pathname === "/api/slice") {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/slice only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const caseItem = getCasePayload(payload);
        const result = await runSlice(caseItem, { env, fetchImpl });
        sendJson(response, 200, result);
      } catch (error) {
        sendJson(response, 400, {
          ok: false,
          provider: env.LLM_PROVIDER || "mock",
          error: {
            code: "invalid_json",
            message: error?.message || "请求体不是合法 JSON。"
          },
          validation: {
            valid: false,
            errors: [],
            warnings: []
          }
        });
      }
      return;
    }

    if (url.pathname === "/api/llm/config") {
      if (request.method !== "GET") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "GET /api/llm/config only"
          }
        });
        return;
      }

      sendJson(response, 200, getLlmProviderConfig(env));
      return;
    }

    if (url.pathname === "/api/llm/diagnostics") {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/llm/diagnostics only"
          }
        });
        return;
      }

      const llmConfig = getLlmProviderConfig(env);
      let result;
      if (llmConfig.provider === "mock") {
        result = {
          ok: true,
          provider: "mock",
          model: "mock",
          base_url: "",
          has_api_key: false,
          allow_remote: false,
          capabilities: {
            base_url_safety: "not_applicable",
            models_endpoint: "mock",
            model_available: true,
            text_chat: "mock",
            text_error_code: ""
          },
          message: "当前是 mock 模式，未调用真实模型。"
        };
      } else if (llmConfig.provider === "openai_compatible") {
        result = await runOpenAiCompatibleLlmDiagnostics({ env, fetchImpl });
      } else if (llmConfig.provider === "openai") {
        result = {
          ok: true,
          provider: "openai",
          model: llmConfig.model || "",
          base_url: llmConfig.base_url || "https://api.openai.com/v1",
          has_api_key: Boolean(llmConfig.has_api_key),
          allow_remote: true,
          capabilities: {
            base_url_safety: "remote_official",
            models_endpoint: "not_checked",
            model_available: null,
            text_chat: "not_checked",
            text_error_code: ""
          },
          message: "官方 OpenAI provider 已读取配置状态；本轮 diagnostics 仅完整支持 openai_compatible，不真实请求官方 OpenAI。"
        };
      } else {
        result = {
          ok: false,
          provider: llmConfig.provider || "unknown",
          model: llmConfig.model || "",
          base_url: llmConfig.base_url || "",
          has_api_key: Boolean(llmConfig.has_api_key),
          allow_remote: Boolean(llmConfig.allow_remote),
          capabilities: {
            base_url_safety: "unknown",
            models_endpoint: "unknown",
            model_available: null,
            text_chat: "unknown",
            text_error_code: ""
          },
          error: {
            code: "unsupported_provider",
            message: "LLM diagnostics currently supports mock, openai, and openai_compatible providers."
          }
        };
      }
      sendJson(response, 200, result);
      return;
    }

    if (url.pathname === "/api/llm-runs") {
      sendJson(response, 200, {
        ok: true,
        runs: getRecentLlmRuns(20)
      });
      return;
    }

    if (url.pathname === "/api/article-audit") {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/article-audit only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const caseItem = getCasePayload(payload);
        const state = await storage.readState();
        const mockCases = await readMockCases(root);
        const result = await runArticleAudit(caseItem, {
          env,
          fetchImpl,
          evidenceCases: [
            ...mockCases,
            ...((state.cases && Array.isArray(state.cases)) ? state.cases : [])
          ]
        });
        sendJson(response, 200, result);
      } catch (error) {
        sendJson(response, 400, {
          ok: false,
          provider: env.LLM_PROVIDER || "mock",
          error: {
            code: "invalid_json",
            message: error?.message || "Request body is not valid JSON."
          },
          validation: {
            valid: false,
            errors: [],
            warnings: []
          }
        });
      }
      return;
    }

    if (url.pathname === "/api/article-audits") {
      if (request.method !== "GET") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "GET /api/article-audits only"
          }
        });
        return;
      }

      const state = await storage.readState();
      sendJson(response, 200, {
        ok: true,
        article_audits: state.article_audits ?? {}
      });
      return;
    }

    if (url.pathname === "/api/multimodal/analyze-image") {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/multimodal/analyze-image only"
          }
        });
        return;
      }

      try {
        const payload = await readJsonBody(request);
        const result = await runMultimodalAnalysis(payload, { env, fetchImpl });
        sendJson(response, 200, result);
      } catch (error) {
        const config = getMultimodalProviderConfig(env);
        sendJson(response, 400, {
          ok: false,
          provider: config.provider,
          model: config.model || "unconfigured",
          run_id: "",
          error: {
            code: "invalid_json",
            message: error?.message || "Request body is not valid JSON."
          },
          validation: {
            valid: false,
            errors: [],
            warnings: []
          }
        });
      }
      return;
    }

    if (url.pathname === "/api/multimodal/config") {
      if (request.method !== "GET") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "GET /api/multimodal/config only"
          }
        });
        return;
      }

      sendJson(response, 200, getMultimodalProviderConfig(env));
      return;
    }

    if (url.pathname === "/api/multimodal/diagnostics") {
      if (request.method !== "POST") {
        sendJson(response, 405, {
          ok: false,
          error: {
            code: "method_not_allowed",
            message: "POST /api/multimodal/diagnostics only"
          }
        });
        return;
      }

      const result = await runOpenAiCompatibleDiagnostics({ env, fetchImpl });
      sendJson(response, 200, result);
      return;
    }

    if (url.pathname === "/api/multimodal-runs") {
      sendJson(response, 200, {
        ok: true,
        runs: getRecentMultimodalRuns(20)
      });
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      sendJson(response, 404, {
        ok: false,
        error: {
          code: "not_found",
          message: "API route not found. Check the request path and server API routing."
        }
      });
      return;
    }

    const targetPath = resolvePublicPath(request.url ?? "/", root);

    if (!targetPath) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    try {
      const body = await readFile(targetPath);
      const type = mimeTypes[extname(targetPath)] ?? "application/octet-stream";
      response.writeHead(200, { "Content-Type": type });
      response.end(body);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
    }
  };
}

export function createAppServer(options = {}) {
  return createServer(createRequestHandler(options));
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const port = Number(process.env.PORT ?? 4173);
  const server = createAppServer({
    rootDir: process.cwd(),
    env: process.env
  });

  server.listen(port, () => {
    console.log(`Rumor Slice Lab AI demo: http://localhost:${port}`);
  });
}
