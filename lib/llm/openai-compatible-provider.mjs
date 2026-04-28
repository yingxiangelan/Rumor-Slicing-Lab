import { buildMockPromptInput } from "../../src/services/mock-llm.js";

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

export function isLocalOpenAiCompatibleLlmBaseUrl(baseUrl) {
  try {
    return isHttpLocalUrl(new URL(cleanBaseUrl(baseUrl)));
  } catch {
    return false;
  }
}

export function validateOpenAiCompatibleLlmBaseUrl(baseUrl, env = process.env) {
  const cleaned = cleanBaseUrl(baseUrl);
  if (!cleaned) {
    return {
      ok: false,
      error: {
        code: "missing_base_url",
        message: "OpenAI-compatible base URL is not configured."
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
        message: "OpenAI-compatible base URL must be a valid URL."
      }
    };
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    return {
      ok: false,
      error: {
        code: "unsafe_base_url",
        message: "OpenAI-compatible base URL must use http or https."
      }
    };
  }

  const allowRemote = isRemoteAllowed(env);
  if (!allowRemote && !isHttpLocalUrl(parsedUrl)) {
    return {
      ok: false,
      error: {
        code: "unsafe_base_url",
        message: "Remote OpenAI-compatible base URLs are disabled unless explicitly allowed."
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

export function getOpenAiCompatibleLlmConfig(env = process.env) {
  const baseValidation = validateOpenAiCompatibleLlmBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL, env);
  const baseUrl = baseValidation.ok ? baseValidation.baseUrl : cleanBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL);

  return {
    ok: baseValidation.ok,
    provider: "openai_compatible",
    model: String(env.OPENAI_COMPATIBLE_MODEL ?? "").trim(),
    base_url: baseUrl,
    has_api_key: Boolean(String(env.OPENAI_COMPATIBLE_API_KEY ?? "").trim()),
    allow_remote: isRemoteAllowed(env),
    is_local_base_url: baseValidation.ok
      ? baseValidation.isLocalBaseUrl
      : isLocalOpenAiCompatibleLlmBaseUrl(baseUrl),
    capabilities: {
      models_endpoint: "unknown",
      model_available: null,
      text_chat: "unknown"
    },
    error: baseValidation.ok ? null : baseValidation.error
  };
}

export function extractOpenAiCompatibleSliceText(responseJson = {}) {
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

function candidateJsonTexts(rawText = "") {
  const trimmed = String(rawText ?? "").trim();
  const candidates = [];
  if (trimmed) candidates.push(trimmed);

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  return [...new Set(candidates.filter(Boolean))];
}

export function parseOpenAiCompatibleSliceJson(rawText = "") {
  for (const candidate of candidateJsonTexts(rawText)) {
    try {
      return {
        ok: true,
        value: JSON.parse(candidate)
      };
    } catch {
      // Try the next candidate.
    }
  }

  return {
    ok: false,
    error: {
      code: "invalid_json",
      message: "OpenAI-compatible model output is not valid JSON."
    }
  };
}

function redactSecrets(value = "", secrets = []) {
  let output = String(value ?? "");
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join("[redacted]");
  }
  return output.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]");
}

export async function runOpenAiCompatibleSliceProvider(caseItem, options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const prompt = buildMockPromptInput(caseItem);
  const baseValidation = validateOpenAiCompatibleLlmBaseUrl(env.OPENAI_COMPATIBLE_BASE_URL, env);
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
      ...providerError("missing_api_key", "OpenAI-compatible API key is not configured."),
      model: model || "unconfigured",
      prompt,
      rawModelOutput: ""
    };
  }

  if (!model) {
    return {
      ...providerError("missing_model", "OpenAI-compatible model is not configured."),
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
          content: prompt.user
        }
      ],
      response_format: {
        type: "json_object"
      },
      max_tokens: 4096,
      temperature: 0
    })
  });

  const responseText = redactSecrets(await response.text(), [apiKey]);
  if (!response.ok) {
    return {
      ...providerError("provider_error", `OpenAI-compatible API returned ${response.status}.`),
      model,
      prompt,
      rawModelOutput: responseText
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

  const rawModelOutput = redactSecrets(extractOpenAiCompatibleSliceText(responseJson), [apiKey]);
  const parsed = parseOpenAiCompatibleSliceJson(rawModelOutput);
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
