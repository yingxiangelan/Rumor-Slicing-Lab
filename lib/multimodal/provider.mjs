import { createHash } from "node:crypto";
import { validateMultimodalResult } from "../schema/multimodal-schema.mjs";
import { runGeminiMultimodalProvider } from "./gemini-provider.mjs";
import { runMockMultimodalProvider } from "./mock-provider.mjs";
import {
  getOpenAiCompatibleConfig,
  runOpenAiCompatibleMultimodalProvider
} from "./openai-compatible-provider.mjs";
import { addMultimodalRun, createMultimodalRunId } from "./run-log.mjs";

const allowedMimeTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxImageBytes = 5 * 1024 * 1024;
const contextLimits = {
  source_name: 200,
  source_url: 500,
  published_at: 80,
  title: 300,
  article_excerpt: 6000,
  ocr_text: 3000
};

function providerName(env = process.env) {
  return (env.MULTIMODAL_PROVIDER || "mock").trim().toLowerCase() || "mock";
}

function providerModel(selectedProvider, env = process.env) {
  if (selectedProvider === "gemini") return env.GEMINI_MODEL || "unconfigured";
  if (selectedProvider === "openai_compatible") return env.OPENAI_COMPATIBLE_MODEL || "unconfigured";
  return "mock";
}

function providerRunner(selectedProvider) {
  if (selectedProvider === "gemini") return runGeminiMultimodalProvider;
  if (selectedProvider === "openai_compatible") return runOpenAiCompatibleMultimodalProvider;
  return runMockMultimodalProvider;
}

function defaultCapabilities({ textChat = "unknown", imageInput = "unknown" } = {}) {
  return {
    models_endpoint: "unknown",
    model_available: null,
    text_chat: textChat,
    image_input: imageInput,
    image_error_code: ""
  };
}

export function getMultimodalProviderConfig(env = process.env) {
  const selectedProvider = providerName(env);
  if (selectedProvider === "openai_compatible") {
    return getOpenAiCompatibleConfig(env);
  }
  if (selectedProvider === "gemini") {
    return {
      ok: true,
      provider: "gemini",
      model: env.GEMINI_MODEL || "",
      base_url: "https://generativelanguage.googleapis.com/v1beta",
      has_api_key: Boolean(env.GEMINI_API_KEY),
      allow_remote: true,
      capabilities: defaultCapabilities()
    };
  }
  return {
    ok: true,
    provider: "mock",
    model: "mock",
    base_url: "",
    has_api_key: false,
    allow_remote: false,
    capabilities: defaultCapabilities({
      textChat: "mock",
      imageInput: "mock"
    })
  };
}

function cleanText(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function sanitizeContext(context = {}) {
  const output = {};
  for (const [key, limit] of Object.entries(contextLimits)) {
    output[key] = cleanText(context[key], limit);
  }
  return output;
}

function safeBase64ByteSize(value = "") {
  if (!value || typeof value !== "string") return 0;
  try {
    return Buffer.from(value, "base64").length;
  } catch {
    return 0;
  }
}

function makeImageMeta(image = {}, byteSize = 0) {
  const hash = image.data_base64
    ? createHash("sha256").update(image.data_base64).digest("hex").slice(0, 16)
    : "";
  return {
    mime_type: image.mime_type ?? "",
    byte_size: byteSize,
    hash
  };
}

function validateInput(payload = {}) {
  const image = payload.image ?? {};

  if (!allowedMimeTypes.has(image.mime_type)) {
    return {
      ok: false,
      error: {
        code: "invalid_payload",
        message: "image.mime_type must be image/png, image/jpeg, or image/webp."
      }
    };
  }

  if (!image.data_base64 || typeof image.data_base64 !== "string") {
    return {
      ok: false,
      error: {
        code: "invalid_payload",
        message: "image.data_base64 is required."
      }
    };
  }

  const byteSize = safeBase64ByteSize(image.data_base64);
  if (!byteSize || byteSize > maxImageBytes) {
    return {
      ok: false,
      error: {
        code: "invalid_payload",
        message: "Image must be valid base64 and no larger than 5MB."
      }
    };
  }

  return {
    ok: true,
    input: {
      image: {
        mime_type: image.mime_type,
        data_base64: image.data_base64
      },
      context: sanitizeContext(payload.context ?? {})
    },
    imageMeta: makeImageMeta(image, byteSize)
  };
}

function errorResponse({ provider, model = "unknown", runId, error, validation }) {
  return {
    ok: false,
    provider,
    model,
    run_id: runId,
    error,
    needs_human_review: true,
    validation: validation ?? {
      valid: false,
      errors: [error],
      warnings: []
    }
  };
}

export async function runMultimodalAnalysis(payload = {}, options = {}) {
  const env = options.env ?? process.env;
  const selectedProvider = providerName(env);
  const runId = createMultimodalRunId();
  const createdAt = new Date().toISOString();
  const inputValidation = validateInput(payload);

  if (!inputValidation.ok) {
    const response = errorResponse({
      provider: selectedProvider,
      model: providerModel(selectedProvider, env),
      runId,
      error: inputValidation.error
    });
    addMultimodalRun({
      run_id: runId,
      provider: response.provider,
      model: response.model,
      created_at: createdAt,
      imageMeta: makeImageMeta(payload.image ?? {}, 0),
      context: sanitizeContext(payload.context ?? {}),
      prompt: null,
      rawModelOutput: "",
      parsedResult: null,
      validation: response.validation,
      error: response.error
    });
    return response;
  }

  const runner = providerRunner(selectedProvider);

  let providerRun;
  try {
    providerRun = await runner(inputValidation.input, options);
  } catch (error) {
    providerRun = {
      ok: false,
      provider: selectedProvider,
      model: providerModel(selectedProvider, env),
      prompt: null,
      rawModelOutput: "",
      error: {
        code: "provider_error",
        message: error?.message ?? "Multimodal provider failed."
      }
    };
  }

  if (providerRun.ok === false) {
    const response = errorResponse({
      provider: providerRun.provider,
      model: providerRun.model,
      runId,
      error: providerRun.error
    });
    addMultimodalRun({
      run_id: runId,
      provider: response.provider,
      model: response.model,
      created_at: createdAt,
      imageMeta: inputValidation.imageMeta,
      context: inputValidation.input.context,
      prompt: providerRun.prompt,
      rawModelOutput: providerRun.rawModelOutput,
      parsedResult: null,
      validation: response.validation,
      error: response.error
    });
    return response;
  }

  const validation = validateMultimodalResult(providerRun.parsedResult);
  if (!validation.valid) {
    const response = errorResponse({
      provider: providerRun.provider,
      model: providerRun.model,
      runId,
      error: {
        code: "schema_error",
        message: "Multimodal output failed Grounded Evidence schema validation."
      },
      validation
    });
    addMultimodalRun({
      run_id: runId,
      provider: response.provider,
      model: response.model,
      created_at: createdAt,
      imageMeta: inputValidation.imageMeta,
      context: inputValidation.input.context,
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
    result: providerRun.parsedResult,
    validation
  };
  addMultimodalRun({
    run_id: runId,
    provider: response.provider,
    model: response.model,
    created_at: createdAt,
    imageMeta: inputValidation.imageMeta,
    context: inputValidation.input.context,
    prompt: providerRun.prompt,
    rawModelOutput: providerRun.rawModelOutput,
    parsedResult: response.result,
    validation,
    error: null
  });
  return response;
}
