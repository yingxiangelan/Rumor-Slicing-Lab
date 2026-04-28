import { buildMockPromptInput } from "../../src/services/mock-llm.js";

function providerError(code, message) {
  return {
    ok: false,
    provider: "openai",
    error: { code, message }
  };
}

export function extractOpenAiText(responseJson = {}) {
  if (typeof responseJson.output_text === "string") return responseJson.output_text;

  const chunks = [];
  for (const item of responseJson.output ?? []) {
    for (const content of item.content ?? []) {
      if (typeof content.text === "string") chunks.push(content.text);
    }
  }

  return chunks.join("\n").trim();
}

export function parseJsonModelOutput(rawText = "") {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: {
        code: "invalid_json",
        message: "模型返回为空，无法解析 JSON。"
      }
    };
  }

  const jsonText = trimmed
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "");

  try {
    return {
      ok: true,
      value: JSON.parse(jsonText)
    };
  } catch {
    return {
      ok: false,
      error: {
        code: "invalid_json",
        message: "模型返回不是合法 JSON。"
      }
    };
  }
}

export async function runOpenAiSliceProvider(caseItem, options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const apiKey = env.OPENAI_API_KEY;
  const model = env.OPENAI_MODEL;
  const prompt = buildMockPromptInput(caseItem);

  if (!apiKey) {
    return {
      ...providerError("missing_api_key", "已选择 openai provider，但服务器缺少可用的 API Key。"),
      model: model || "unconfigured",
      prompt,
      rawModelOutput: ""
    };
  }

  if (!model) {
    return {
      ...providerError("provider_error", "LLM_PROVIDER=openai 但未设置 OPENAI_MODEL。"),
      model: "unconfigured",
      prompt,
      rawModelOutput: ""
    };
  }

  if (typeof fetchImpl !== "function") {
    return {
      ...providerError("provider_error", "当前 Node 环境没有可用 fetch，无法调用 OpenAI。"),
      model,
      prompt,
      rawModelOutput: ""
    };
  }

  const response = await fetchImpl("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      instructions: prompt.system,
      input: prompt.user
    })
  });

  const responseText = await response.text();
  if (!response.ok) {
    return {
      ...providerError("provider_error", `OpenAI API 返回 ${response.status}。`),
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
      ...providerError("invalid_json", "OpenAI API 响应不是合法 JSON。"),
      model,
      prompt,
      rawModelOutput: responseText
    };
  }

  const rawModelOutput = extractOpenAiText(responseJson);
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
    provider: "openai",
    model,
    prompt,
    rawModelOutput,
    parsedResult: parsed.value
  };
}
