import { isIP } from "node:net";

const allowedDomains = new Set([
  "www.piyao.org.cn",
  "piyao.org.cn"
]);

function error(code, message) {
  return {
    ok: false,
    error: { code, message }
  };
}

function normalizeHostname(hostname = "") {
  return hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
}

function isPrivateIpv4(hostname) {
  const parts = hostname.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }

  const [first, second] = parts;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first === 169 && second === 254 ||
    first === 172 && second >= 16 && second <= 31 ||
    first === 192 && second === 168
  );
}

function isPrivateIpv6(hostname) {
  return (
    hostname === "::1" ||
    hostname.startsWith("fc") ||
    hostname.startsWith("fd") ||
    hostname.startsWith("fe80:")
  );
}

function isUnsafeHost(hostname) {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return true;
  if (normalized === "localhost" || normalized.endsWith(".localhost")) return true;
  if (isIP(normalized) === 4) return isPrivateIpv4(normalized);
  if (isIP(normalized) === 6) return isPrivateIpv6(normalized);
  return false;
}

export function validateImportUrl(input) {
  let parsed;
  try {
    parsed = new URL(String(input ?? "").trim());
  } catch {
    return error("invalid_url", "请输入合法 URL。");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return error("unsafe_url", "仅允许 http 或 https URL。");
  }

  const domain = parsed.hostname.toLowerCase();
  if (isUnsafeHost(domain)) {
    return error("unsafe_url", "URL 指向本机、内网或空 host，已拒绝抓取。");
  }

  if (!allowedDomains.has(domain)) {
    return error("unsupported_domain", "当前版本只支持指定权威辟谣来源 URL。");
  }

  parsed.hash = "";
  return {
    ok: true,
    url: parsed.href,
    domain
  };
}

export function isAllowedImportDomain(domain) {
  return allowedDomains.has(String(domain ?? "").toLowerCase());
}
