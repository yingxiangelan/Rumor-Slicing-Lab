import {
  extractOpenAiCompatibleText,
  getOpenAiCompatibleConfig,
  isImagePayloadUnsupportedResponse,
  sanitizeOpenAiCompatibleText,
  validateOpenAiCompatibleBaseUrl
} from "./openai-compatible-provider.mjs";

const tinyPngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

function emptyCapabilities() {
  return {
    models_endpoint: "unknown",
    model_available: null,
    text_chat: "unknown",
    image_input: "unknown",
    image_error_code: "",
    recommended_next_step: ""
  };
}

function safeBaseResponse(config, capabilities = emptyCapabilities()) {
  return {
    ok: false,
    provider: "openai_compatible",
    model: config.model || "",
    base_url: config.base_url || "",
    has_api_key: config.has_api_key,
    allow_remote: config.allow_remote,
    capabilities,
    error: null
  };
}

function authHeaders(apiKey) {
  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${apiKey}`
  };
}

async function readJsonSafely(response) {
  const text = await response.text();
  try {
    return {
      ok: true,
      text,
      json: JSON.parse(text)
    };
  } catch {
    return {
      ok: false,
      text,
      json: null
    };
  }
}

function getModelIds(responseJson = {}) {
  const data = Array.isArray(responseJson.data) ? responseJson.data : [];
  return data
    .map((item) => typeof item === "string" ? item : item?.id)
    .filter(Boolean);
}

async function checkModelsEndpoint({ baseUrl, apiKey, model, fetchImpl, capabilities }) {
  const response = await fetchImpl(`${baseUrl}/models`, {
    method: "GET",
    headers: authHeaders(apiKey)
  });
  const parsed = await readJsonSafely(response);

  if (!response.ok || !parsed.ok) {
    capabilities.models_endpoint = "error";
    capabilities.model_available = false;
    return;
  }

  const modelIds = getModelIds(parsed.json);
  capabilities.models_endpoint = "ok";
  capabilities.model_available = modelIds.includes(model);
}

async function checkTextChat({ baseUrl, apiKey, model, fetchImpl, capabilities }) {
  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: authHeaders(apiKey),
    body: JSON.stringify({
      model,
      messages: [{
        role: "user",
        content: "Return exactly COPILOT_PROXY_OK."
      }]
    })
  });
  const parsed = await readJsonSafely(response);

  if (!response.ok || !parsed.ok) {
    capabilities.text_chat = "error";
    return;
  }

  const text = extractOpenAiCompatibleText(parsed.json);
  capabilities.text_chat = text.includes("COPILOT_PROXY_OK") ? "ok" : "error";
}

async function checkImagePayload({ baseUrl, apiKey, model, fetchImpl, capabilities }) {
  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: authHeaders(apiKey),
    body: JSON.stringify({
      model,
      messages: [{
        role: "user",
        content: [
          {
            type: "text",
            text: "Describe visible text only. Return JSON."
          },
          {
            type: "image_url",
            image_url: {
              url: `data:image/png;base64,${tinyPngBase64}`
            }
          }
        ]
      }]
    })
  });
  const parsed = await readJsonSafely(response);
  const responseText = sanitizeOpenAiCompatibleText(parsed.text);

  if (response.ok) {
    capabilities.image_input = "ok";
    capabilities.image_error_code = "";
    return;
  }

  if (isImagePayloadUnsupportedResponse(response.status, responseText)) {
    capabilities.image_input = "unsupported";
    capabilities.image_error_code = "image_payload_unsupported";
    capabilities.recommended_next_step = "当前代理文本可用，但图片 payload 不兼容；请使用手动 OCR 文本输入、URL 导入，或切换官方 Gemini provider。";
    return;
  }

  capabilities.image_input = "error";
  capabilities.image_error_code = "provider_error";
  capabilities.recommended_next_step = "检查代理支持的图片格式，或改用官方 Gemini provider。";
}

export async function runOpenAiCompatibleDiagnostics(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const config = getOpenAiCompatibleConfig(env);
  const capabilities = emptyCapabilities();
  const response = safeBaseResponse(config, capabilities);
  const baseValidation = validateOpenAiCompatibleBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL, env);
  const apiKey = String(env.OPENAI_COMPATIBLE_API_KEY ?? "").trim();
  const model = String(env.OPENAI_COMPATIBLE_MODEL ?? "").trim();

  if (!baseValidation.ok) {
    return {
      ...response,
      error: baseValidation.error
    };
  }

  if (!apiKey) {
    return {
      ...response,
      error: {
        code: "missing_api_key",
        message: "MULTIMODAL_PROVIDER=openai_compatible, but OPENAI_COMPATIBLE_API_KEY is not configured."
      }
    };
  }

  if (!model) {
    return {
      ...response,
      error: {
        code: "missing_model",
        message: "MULTIMODAL_PROVIDER=openai_compatible, but OPENAI_COMPATIBLE_MODEL is not configured."
      }
    };
  }

  if (typeof fetchImpl !== "function") {
    return {
      ...response,
      error: {
        code: "provider_error",
        message: "Current Node runtime does not provide fetch."
      }
    };
  }

  try {
    await checkModelsEndpoint({
      baseUrl: baseValidation.baseUrl,
      apiKey,
      model,
      fetchImpl,
      capabilities
    });
    await checkTextChat({
      baseUrl: baseValidation.baseUrl,
      apiKey,
      model,
      fetchImpl,
      capabilities
    });
    await checkImagePayload({
      baseUrl: baseValidation.baseUrl,
      apiKey,
      model,
      fetchImpl,
      capabilities
    });
  } catch (error) {
    return {
      ...response,
      capabilities,
      error: {
        code: "provider_error",
        message: error?.message ?? "OpenAI-compatible diagnostics failed."
      }
    };
  }

  return {
    ...response,
    ok: capabilities.models_endpoint === "ok" &&
      capabilities.model_available === true &&
      capabilities.text_chat === "ok",
    capabilities,
    error: null
  };
}
