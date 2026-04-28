import { validateImportUrl } from "./url-safety.mjs";

const defaultMaxBytes = 512 * 1024;
const defaultTimeoutMs = 8000;
const defaultMaxRedirects = 3;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

function fetchError(code, message) {
  return {
    ok: false,
    error: { code, message }
  };
}

async function readBodyWithLimit(response, maxBytes) {
  const contentLength = Number(response.headers?.get?.("content-length") ?? 0);
  if (contentLength > maxBytes) {
    return fetchError("fetch_failed", "响应体过大，已停止导入。");
  }

  if (!response.body?.getReader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      return fetchError("fetch_failed", "响应体过大，已停止导入。");
    }
    return { ok: true, html: text };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return fetchError("fetch_failed", "响应体过大，已停止导入。");
    }
    chunks.push(decoder.decode(value, { stream: true }));
  }

  chunks.push(decoder.decode());
  return { ok: true, html: chunks.join("") };
}

export async function fetchWithSafeRedirects(url, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const maxRedirects = options.maxRedirects ?? defaultMaxRedirects;
  const requestOptions = options.requestOptions ?? {};
  let current = validateImportUrl(url);
  let redirects = 0;

  if (!current.ok) return current;

  while (true) {
    const response = await fetchImpl(current.url, {
      ...requestOptions,
      redirect: "manual"
    });

    if (!redirectStatuses.has(response?.status)) {
      return {
        ok: true,
        response,
        url: current.url,
        domain: current.domain
      };
    }

    if (redirects >= maxRedirects) {
      return fetchError("fetch_failed", "重定向次数过多，已停止导入。");
    }

    const location = response.headers?.get?.("location");
    if (!location) {
      return fetchError("fetch_failed", "重定向响应缺少 Location。");
    }

    let nextUrl;
    try {
      nextUrl = new URL(location, current.url).href;
    } catch {
      return fetchError("unsafe_url", "重定向目标 URL 不安全。");
    }

    current = validateImportUrl(nextUrl);
    if (!current.ok) return current;
    redirects += 1;
  }
}

export async function fetchArticleHtml(url, options = {}) {
  const validated = validateImportUrl(url);
  if (!validated.ok) return validated;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return fetchError("fetch_failed", "当前运行环境没有可用 fetch。");
  }

  const maxBytes = options.maxBytes ?? defaultMaxBytes;
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const maxRedirects = options.maxRedirects ?? defaultMaxRedirects;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fetched = await fetchWithSafeRedirects(validated.url, {
      fetchImpl,
      maxRedirects,
      requestOptions: {
        method: "GET",
        signal: controller.signal,
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          "User-Agent": "RumorSliceLabAI/0.1 URL import demo"
        }
      }
    });
    if (!fetched.ok) return fetched;

    const response = fetched.response;
    if (!response?.ok) {
      return fetchError("fetch_failed", `抓取失败，HTTP 状态：${response?.status ?? "unknown"}。`);
    }

    const body = await readBodyWithLimit(response, maxBytes);
    if (!body.ok) return body;

    return {
      ok: true,
      url: fetched.url,
      domain: fetched.domain,
      html: body.html
    };
  } catch (caught) {
    const message = caught?.name === "AbortError"
      ? "抓取超时。"
      : "抓取失败。";
    return fetchError("fetch_failed", message);
  } finally {
    clearTimeout(timeout);
  }
}
