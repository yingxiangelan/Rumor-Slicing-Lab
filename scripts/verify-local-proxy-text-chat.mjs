const baseUrl = "http://127.0.0.1:4142/v1";
const chatCompletionsUrl = "http://127.0.0.1:4142/v1/chat/completions";
const model = "gemini-3-flash-preview";
const apiKey = "anything";

function redact(value = "") {
  return String(value ?? "")
    .split(apiKey).join("[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]");
}

async function main() {
  const response = await fetch(chatCompletionsUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "user",
          content: "Return COPILOT_PROXY_OK"
        }
      ],
      max_tokens: 256,
      temperature: 0
    })
  });
  const rawText = redact(await response.text());

  if (!response.ok) {
    console.error(JSON.stringify({
      ok: false,
      provider: "openai_compatible",
      model,
      base_url: baseUrl,
      error: {
        code: "provider_error",
        message: `Local proxy returned HTTP ${response.status}.`,
        response_summary: rawText.slice(0, 240)
      },
      next_step: "请先启动本地 4142 OpenAI-compatible 代理，再重新运行该脚本；不要 fallback 到 mock。"
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch {
    console.error(JSON.stringify({
      ok: false,
      provider: "openai_compatible",
      model,
      base_url: baseUrl,
      error: {
        code: "invalid_json",
        message: "Local proxy response is not valid JSON.",
        response_summary: rawText.slice(0, 240)
      },
      next_step: "检查本地代理是否返回 OpenAI-compatible chat completions JSON。"
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  const text = payload.choices?.[0]?.message?.content ?? "";
  const ok = String(text).includes("COPILOT_PROXY_OK");
  console.log(JSON.stringify({
    ok,
    provider: "openai_compatible",
    model,
    base_url: baseUrl,
    text_chat: ok ? "ok" : "unexpected_output",
    returned_text: ok ? "COPILOT_PROXY_OK" : String(text).slice(0, 120),
    next_step: ok
      ? "Text chat is reachable. Next run verify-local-llm-slice.mjs or trigger /api/slice from the browser."
      : "The proxy responded, but not with COPILOT_PROXY_OK. Check model routing before running slice/audit validation."
  }, null, 2));
  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    provider: "openai_compatible",
    model,
    base_url: baseUrl,
    error: {
      code: "request_error",
      message: error?.message ?? "Local proxy text chat verification failed."
    },
    next_step: "确认 http://127.0.0.1:4142/v1 可访问；真实代理不可达不是项目失败，但必须清楚展示。"
  }, null, 2));
  process.exitCode = 1;
});
