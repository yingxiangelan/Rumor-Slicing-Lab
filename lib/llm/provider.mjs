import { validateSliceResult } from "../schema/slice-schema.mjs";
import { runMockSliceProvider } from "./mock-provider.mjs";
import {
  getOpenAiCompatibleLlmConfig,
  runOpenAiCompatibleSliceProvider
} from "./openai-compatible-provider.mjs";
import { runOpenAiSliceProvider } from "./openai-provider.mjs";
import { addLlmRun, createRunId } from "./run-log.mjs";

function providerName(env = process.env) {
  return (env.LLM_PROVIDER || "mock").trim().toLowerCase() || "mock";
}

function errorResponse({ provider, model = "unknown", runId, error, validation }) {
  return {
    ok: false,
    provider,
    model,
    run_id: runId,
    error,
    validation: validation ?? {
      valid: false,
      errors: [error],
      warnings: []
    }
  };
}

function providerModel(selectedProvider, env = process.env) {
  if (selectedProvider === "openai") return env.OPENAI_MODEL || "unconfigured";
  if (selectedProvider === "openai_compatible") return env.OPENAI_COMPATIBLE_MODEL || "unconfigured";
  return "mock";
}

function providerRunner(selectedProvider) {
  if (selectedProvider === "openai") return runOpenAiSliceProvider;
  if (selectedProvider === "openai_compatible") return runOpenAiCompatibleSliceProvider;
  return runMockSliceProvider;
}

export function getLlmProviderConfig(env = process.env) {
  const selectedProvider = providerName(env);
  if (selectedProvider === "openai_compatible") {
    return getOpenAiCompatibleLlmConfig(env);
  }
  if (selectedProvider === "openai") {
    return {
      ok: true,
      provider: "openai",
      model: env.OPENAI_MODEL || "",
      base_url: "https://api.openai.com/v1",
      has_api_key: Boolean(env.OPENAI_API_KEY),
      allow_remote: true,
      capabilities: {
        models_endpoint: "unknown",
        model_available: null,
        text_chat: "unknown"
      }
    };
  }
  return {
    ok: true,
    provider: "mock",
    model: "mock",
    base_url: "",
    has_api_key: false,
    allow_remote: false,
    capabilities: {
      models_endpoint: "mock",
      model_available: true,
      text_chat: "mock"
    }
  };
}

export async function runSlice(caseItem, options = {}) {
  const env = options.env ?? process.env;
  const selectedProvider = providerName(env);
  const runId = createRunId();
  const createdAt = new Date().toISOString();
  const runner = providerRunner(selectedProvider);

  let providerRun;
  try {
    providerRun = await runner(caseItem, options);
  } catch (error) {
    providerRun = {
      ok: false,
      provider: selectedProvider,
      model: providerModel(selectedProvider, env),
      prompt: null,
      rawModelOutput: "",
      error: {
        code: "provider_error",
        message: error?.message || "LLM provider 调用失败。"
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

    addLlmRun({
      run_id: runId,
      type: "slice",
      provider: response.provider,
      model: response.model,
      created_at: createdAt,
      caseItem,
      prompt: providerRun.prompt,
      rawModelOutput: providerRun.rawModelOutput,
      parsedResult: null,
      validation: response.validation,
      error: response.error
    });

    return response;
  }

  const validation = validateSliceResult(providerRun.parsedResult, caseItem);
  if (!validation.valid) {
    const response = errorResponse({
      provider: providerRun.provider,
      model: providerRun.model,
      runId,
      error: {
        code: "schema_error",
        message: "LLM 输出未通过切片 JSON schema 校验。"
      },
      validation
    });

    addLlmRun({
      run_id: runId,
      type: "slice",
      provider: response.provider,
      model: response.model,
      created_at: createdAt,
      caseItem,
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

  addLlmRun({
    run_id: runId,
    type: "slice",
    provider: response.provider,
    model: response.model,
    created_at: createdAt,
    caseItem,
    prompt: providerRun.prompt,
    rawModelOutput: providerRun.rawModelOutput,
    parsedResult: response.result,
    validation,
    error: null
  });

  return response;
}
