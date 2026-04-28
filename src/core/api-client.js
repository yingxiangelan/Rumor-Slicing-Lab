const quotedSecretFieldPattern = /(["'])([^"']*(?:api[_-]?key|token|secret|authorization)[^"']*)\1(\s*:\s*)(["'])(?:\\.|(?!\4).)*\4/gi;

export function redactSensitiveText(value = "") {
  return String(value ?? "")
    .replace(quotedSecretFieldPattern, "$1$2$1$3$4[redacted]$4")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/(authorization\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]")
    .replace(/((?:api[_-]?key|token|secret)\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]");
}

function responseSummary(text = "") {
  return redactSensitiveText(text).slice(0, 240);
}

export async function readApiJson(response, label = "API") {
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  const statusText = `HTTP status ${response.status}`;
  const summary = responseSummary(text);

  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      ok: false,
      error: {
        code: "non_json_response",
        message: `${label} returned ${statusText}; response is not JSON. Response summary: ${summary || "(empty)"}. 建议检查静态服务边界或 API 路由。`
      }
    };
  }

  try {
    const payload = JSON.parse(text || "{}");
    if (!response.ok && payload.ok !== false) {
      return {
        ok: false,
        error: {
          code: "http_error",
          message: `${label} returned ${statusText}.`
        }
      };
    }
    return payload;
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "invalid_json_response",
        message: `${label} returned ${statusText}; JSON parse failed: ${error?.message ?? "unknown error"}. Response summary: ${summary || "(empty)"}. 建议检查静态服务边界或 API 路由。`
      }
    };
  }
}

export async function postJson(url, body, label = "API") {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
    return readApiJson(response, label);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "request_error",
        message: `${label} request failed: ${redactSensitiveText(error?.message ?? "unknown error")}`
      }
    };
  }
}
