import { parseJsonModelOutput } from "./gemini-provider.mjs";
import { buildMultimodalPrompt } from "./mock-provider.mjs";

function providerError(code, message) {
  return {
    ok: false,
    provider: "openai_compatible",
    error: { code, message }
  };
}

function cleanBaseUrl(value = "") {
  return String(value ?? "").trim().replace(/\/+$/, "");
}

function isRemoteAllowed(env = process.env) {
  return String(env.OPENAI_COMPATIBLE_ALLOW_REMOTE ?? "false").trim().toLowerCase() === "true";
}

function isHttpLocalUrl(parsedUrl) {
  const host = parsedUrl.hostname.toLowerCase();
  return parsedUrl.protocol === "http:" && (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]"
  );
}

export function isLocalOpenAiCompatibleBaseUrl(baseUrl) {
  try {
    return isHttpLocalUrl(new URL(cleanBaseUrl(baseUrl)));
  } catch {
    return false;
  }
}

export function validateOpenAiCompatibleBaseUrl(baseUrl, env = process.env) {
  const cleaned = cleanBaseUrl(baseUrl);
  if (!cleaned) {
    return {
      ok: false,
      error: {
        code: "missing_base_url",
        message: "MULTIMODAL_PROVIDER=openai_compatible, but OPENAI_COMPATIBLE_BASE_URL is not configured."
      }
    };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(cleaned);
  } catch {
    return {
      ok: false,
      error: {
        code: "invalid_base_url",
        message: "OPENAI_COMPATIBLE_BASE_URL must be a valid URL."
      }
    };
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    return {
      ok: false,
      error: {
        code: "unsafe_base_url",
        message: "OPENAI_COMPATIBLE_BASE_URL must use http or https."
      }
    };
  }

  const allowRemote = isRemoteAllowed(env);
  if (!allowRemote && !isHttpLocalUrl(parsedUrl)) {
    return {
      ok: false,
      error: {
        code: "unsafe_base_url",
        message: "Remote OpenAI-compatible base URLs are disabled unless OPENAI_COMPATIBLE_ALLOW_REMOTE=true."
      }
    };
  }

  return {
    ok: true,
    baseUrl: cleaned,
    allowRemote,
    isLocalBaseUrl: isHttpLocalUrl(parsedUrl)
  };
}

export function getOpenAiCompatibleConfig(env = process.env) {
  const baseValidation = validateOpenAiCompatibleBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL, env);
  const baseUrl = baseValidation.ok ? baseValidation.baseUrl : cleanBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL);
  const allowRemote = isRemoteAllowed(env);

  return {
    ok: baseValidation.ok,
    provider: "openai_compatible",
    model: String(env.OPENAI_COMPATIBLE_MODEL ?? "").trim(),
    base_url: baseUrl,
    has_api_key: Boolean(String(env.OPENAI_COMPATIBLE_API_KEY ?? "").trim()),
    allow_remote: allowRemote,
    is_local_base_url: baseValidation.ok ? baseValidation.isLocalBaseUrl : isLocalOpenAiCompatibleBaseUrl(baseUrl),
    capabilities: {
      models_endpoint: "unknown",
      model_available: null,
      text_chat: "unknown",
      image_input: "unknown",
      image_error_code: ""
    },
    error: baseValidation.ok ? null : baseValidation.error
  };
}

export function extractOpenAiCompatibleText(responseJson = {}) {
  const content = responseJson.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part?.text === "string") return part.text;
        return "";
      })
      .filter(Boolean)
      .join("\n")
      .trim();
  }

  return "";
}

export function sanitizeOpenAiCompatibleText(value = "") {
  return String(value ?? "")
    .replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "data:image/[redacted];base64,[redacted]")
    .replace(/[A-Za-z0-9+/=]{120,}/g, "[redacted long base64]");
}

export function isImagePayloadUnsupportedResponse(status, responseText = "") {
  const text = String(responseText ?? "").toLowerCase();
  return Number(status) === 400 && (
    text.includes("invalid_request_body") ||
    text.includes("invalid request body")
  );
}

export async function runOpenAiCompatibleMultimodalProvider(input = {}, options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const prompt = buildMultimodalPrompt(input);
  const baseValidation = validateOpenAiCompatibleBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL, env);
  const model = String(env.OPENAI_COMPATIBLE_MODEL ?? "").trim();
  const apiKey = String(env.OPENAI_COMPATIBLE_API_KEY ?? "").trim();

  if (!baseValidation.ok) {
    return {
      ...providerError(baseValidation.error.code, baseValidation.error.message),
      model: model || "unconfigured",
      prompt,
      rawModelOutput: ""
    };
  }

  if (!apiKey) {
    return {
      ...providerError("missing_api_key", "MULTIMODAL_PROVIDER=openai_compatible, but OPENAI_COMPATIBLE_API_KEY is not configured."),
      model: model || "unconfigured",
      prompt,
      rawModelOutput: ""
    };
  }

  if (!model) {
    return {
      ...providerError("missing_model", "MULTIMODAL_PROVIDER=openai_compatible, but OPENAI_COMPATIBLE_MODEL is not configured."),
      model: "unconfigured",
      prompt,
      rawModelOutput: ""
    };
  }

  if (typeof fetchImpl !== "function") {
    return {
      ...providerError("provider_error", "Current Node runtime does not provide fetch."),
      model,
      prompt,
      rawModelOutput: ""
    };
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
        {
          role: "system",
          content: prompt.system
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: prompt.user
            },
            {
              type: "image_url",
              image_url: {
                url: `data:${input.image.mime_type};base64,${input.image.data_base64}`
              }
            }
          ]
        }
      ],
      response_format: {
        type: "json_object"
      }
    })
  });

  const responseText = await response.text();
  if (!response.ok) {
    const safeResponseText = sanitizeOpenAiCompatibleText(responseText);
    if (isImagePayloadUnsupportedResponse(response.status, responseText)) {
      return {
        ...providerError(
          "image_payload_unsupported",
          "The current OpenAI-compatible proxy does not accept image_url image payloads. A working text chat request does not mean image input is supported. Use the proxy-supported image format or the official Gemini API."
        ),
        model,
        prompt,
        rawModelOutput: safeResponseText
      };
    }

    return {
      ...providerError("provider_error", `OpenAI-compatible API returned ${response.status}.`),
      model,
      prompt,
      rawModelOutput: safeResponseText
    };
  }

  let responseJson;
  try {
    responseJson = JSON.parse(responseText);
  } catch {
    return {
      ...providerError("invalid_json", "OpenAI-compatible API response is not valid JSON."),
      model,
      prompt,
      rawModelOutput: responseText
    };
  }

  const rawModelOutput = extractOpenAiCompatibleText(responseJson);
  const parsed = parseJsonModelOutput(rawModelOutput);
  if (!parsed.ok) {
    return {
      ...providerError(parsed.error.code, parsed.error.message),
      model,
      prompt,
      rawModelOutput
    };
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
