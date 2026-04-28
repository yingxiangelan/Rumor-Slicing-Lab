import { buildMultimodalPrompt } from "./mock-provider.mjs";

function providerError(code, message) {
  return {
    ok: false,
    provider: "gemini",
    error: { code, message }
  };
}

export function extractGeminiText(responseJson = {}) {
  const chunks = [];
  for (const candidate of responseJson.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      if (typeof part.text === "string") chunks.push(part.text);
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
        message: "Gemini returned empty text; JSON cannot be parsed."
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
        message: "Gemini response is not valid JSON."
      }
    };
  }
}

export async function runGeminiMultimodalProvider(input = {}, options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const apiKey = env.GEMINI_API_KEY;
  const model = env.GEMINI_MODEL;
  const prompt = buildMultimodalPrompt(input);

  if (!apiKey) {
    return {
      ...providerError("missing_api_key", "MULTIMODAL_PROVIDER=gemini, but GEMINI_API_KEY is not configured."),
      model: model || "unconfigured",
      prompt,
      rawModelOutput: ""
    };
  }

  if (!model) {
    return {
      ...providerError("missing_model", "MULTIMODAL_PROVIDER=gemini, but GEMINI_MODEL is not configured."),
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

  const response = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: prompt.system }]
        },
        contents: [{
          role: "user",
          parts: [
            { text: prompt.user },
            {
              inline_data: {
                mime_type: input.image.mime_type,
                data: input.image.data_base64
              }
            }
          ]
        }],
        generationConfig: {
          response_mime_type: "application/json"
        }
      })
    }
  );

  const responseText = await response.text();
  if (!response.ok) {
    return {
      ...providerError("provider_error", `Gemini API returned ${response.status}.`),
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
      ...providerError("invalid_json", "Gemini API response is not valid JSON."),
      model,
      prompt,
      rawModelOutput: responseText
    };
  }

  const rawModelOutput = extractGeminiText(responseJson);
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
    provider: "gemini",
    model,
    prompt,
    rawModelOutput,
    parsedResult: parsed.value
  };
}
