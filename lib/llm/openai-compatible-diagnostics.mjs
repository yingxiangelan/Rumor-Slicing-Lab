import {
  extractOpenAiCompatibleSliceText,
  validateOpenAiCompatibleLlmBaseUrl
} from "./openai-compatible-provider.mjs";

function redactSecrets(value = "", secrets = []) {
  let output = String(value ?? "");
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join("[redacted]");
  }
  return output.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]");
}

function baseCapabilities(overrides = {}) {
  return {
    base_url_safety: "unknown",
    models_endpoint: "unknown",
    model_available: null,
    text_chat: "unknown",
    text_error_code: "",
    ...overrides
  };
}

function diagnosticError(code, message, details = {}) {
  return {
    ok: false,
    provider: "openai_compatible",
    model: details.model ?? "",
    base_url: details.baseUrl ?? "",
    has_api_key: Boolean(details.hasApiKey),
    allow_remote: Boolean(details.allowRemote),
    capabilities: details.capabilities ?? baseCapabilities(),
    error: { code, message }
  };
}

async function readJsonResponse(response, apiKey) {
  const rawText = redactSecrets(await response.text(), [apiKey]);
  try {
    return {
      ok: true,
      rawText,
      json: JSON.parse(rawText)
    };
  } catch {
    return {
      ok: false,
      rawText,
      error: {
        code: "invalid_json",
        message: "OpenAI-compatible diagnostics response is not valid JSON."
      }
    };
  }
}

function hasModel(modelsJson = {}, model = "") {
  const entries = Array.isArray(modelsJson.data) ? modelsJson.data : [];
  return entries.some((entry) => entry?.id === model);
}

export async function runOpenAiCompatibleLlmDiagnostics(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const model = String(env.OPENAI_COMPATIBLE_MODEL ?? "").trim();
  const apiKey = String(env.OPENAI_COMPATIBLE_API_KEY ?? "").trim();
  const baseValidation = validateOpenAiCompatibleLlmBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL, env);
  const baseUrl = baseValidation.ok
    ? baseValidation.baseUrl
    : String(env.OPENAI_COMPATIBLE_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const allowRemote = String(env.OPENAI_COMPATIBLE_ALLOW_REMOTE ?? "false").trim().toLowerCase() === "true";

  if (!baseValidation.ok) {
    return diagnosticError(baseValidation.error.code, baseValidation.error.message, {
      model,
      baseUrl,
      hasApiKey: Boolean(apiKey),
      allowRemote,
      capabilities: baseCapabilities({ base_url_safety: "error" })
    });
  }

  if (!model) {
    return diagnosticError("missing_model", "OpenAI-compatible model is not configured.", {
      model,
      baseUrl,
      hasApiKey: Boolean(apiKey),
      allowRemote: baseValidation.allowRemote,
      capabilities: baseCapabilities({ base_url_safety: "ok" })
    });
  }

  if (!apiKey) {
    return diagnosticError("missing_api_key", "OpenAI-compatible API key is not configured.", {
      model,
      baseUrl,
      hasApiKey: false,
      allowRemote: baseValidation.allowRemote,
      capabilities: baseCapabilities({ base_url_safety: "ok" })
    });
  }

  if (typeof fetchImpl !== "function") {
    return diagnosticError("provider_error", "Current Node runtime does not provide fetch.", {
      model,
      baseUrl,
      hasApiKey: true,
      allowRemote: baseValidation.allowRemote,
      capabilities: baseCapabilities({ base_url_safety: "ok" })
    });
  }

  const capabilities = baseCapabilities({ base_url_safety: "ok" });
  let modelAvailable = null;

  try {
    const modelsResponse = await fetchImpl(`${baseValidation.baseUrl}/models`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${apiKey}`
      }
    });
    const modelsPayload = await readJsonResponse(modelsResponse, apiKey);
    if (modelsResponse.ok && modelsPayload.ok) {
      capabilities.models_endpoint = "ok";
      modelAvailable = hasModel(modelsPayload.json, model);
      capabilities.model_available = modelAvailable;
    } else {
      capabilities.models_endpoint = "error";
      capabilities.model_available = null;
    }
  } catch {
    capabilities.models_endpoint = "error";
    capabilities.model_available = null;
  }

  try {
    const chatResponse = await fetchImpl(`${baseValidation.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "You are a diagnostics probe. Reply with COPILOT_PROXY_OK only."
          },
          {
            role: "user",
            content: "Return COPILOT_PROXY_OK."
          }
        ],
        max_tokens: 256,
        temperature: 0
      })
    });
    const chatPayload = await readJsonResponse(chatResponse, apiKey);
    const text = chatPayload.ok ? extractOpenAiCompatibleSliceText(chatPayload.json) : "";
    if (chatResponse.ok && /COPILOT_PROXY_OK/i.test(text)) {
      capabilities.text_chat = "ok";
    } else {
      capabilities.text_chat = "error";
      capabilities.text_error_code = chatPayload.error?.code ?? `http_${chatResponse.status}`;
    }
  } catch {
    capabilities.text_chat = "error";
    capabilities.text_error_code = "request_error";
  }

  const ok = capabilities.text_chat === "ok" && capabilities.model_available !== false;
  return {
    ok,
    provider: "openai_compatible",
    model,
    base_url: baseValidation.baseUrl,
    has_api_key: true,
    allow_remote: baseValidation.allowRemote,
    capabilities,
    error: ok ? null : {
      code: capabilities.text_chat === "ok" ? "model_unavailable" : "text_chat_failed",
      message: capabilities.text_chat === "ok"
        ? "Configured model was not found in /models."
        : "OpenAI-compatible text chat diagnostics failed."
    }
  };
}
