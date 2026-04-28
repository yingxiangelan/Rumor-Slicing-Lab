function parseError(code, message) {
  return {
    ok: false,
    error: { code, message }
  };
}

function decodeEntities(value = "") {
  return String(value)
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripNoise(html = "") {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/<header[\s\S]*?<\/header>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "");
}

function stripTags(html = "") {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function parseAttributes(tag = "") {
  const attrs = {};
  const attrPattern = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = attrPattern.exec(tag))) {
    attrs[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function findMeta(html, names) {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const metaPattern = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaPattern.exec(html))) {
    const attrs = parseAttributes(match[0]);
    const key = String(attrs.name ?? attrs.property ?? "").toLowerCase();
    if (wanted.has(key) && attrs.content) return attrs.content.trim();
  }
  return "";
}

function firstMatch(patterns, html) {
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return stripTags(match[1]);
  }
  return "";
}

function normalizeDate(value = "") {
  const text = decodeEntities(value);
  const dashed = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (dashed) {
    return `${dashed[1]}-${dashed[2].padStart(2, "0")}-${dashed[3].padStart(2, "0")}`;
  }

  const chinese = text.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
  if (chinese) {
    return `${chinese[1]}-${chinese[2].padStart(2, "0")}-${chinese[3].padStart(2, "0")}`;
  }

  return "";
}

function extractPublishedAt(html, text) {
  const metaValue = findMeta(html, [
    "pubdate",
    "publishdate",
    "publish_date",
    "article:published_time",
    "date",
    "dc.date"
  ]);
  return normalizeDate(metaValue) || normalizeDate(text.match(/发布时间[:：]\s*([^\n\r<]+)/)?.[1] ?? text);
}

function extractSourceName(html, text, domain) {
  const metaValue = findMeta(html, ["source", "author", "dc.source"]);
  const fromText = text.match(/来源[:：]\s*([^\s　|｜·。]+)/)?.[1] ?? "";
  if (metaValue) return metaValue;
  if (fromText) return fromText;
  return domain?.includes("piyao.org.cn") ? "中国互联网联合辟谣平台" : "待人工确认来源";
}

function extractTitle(html) {
  const title = firstMatch([
    /<h1\b[^>]*>([\s\S]*?)<\/h1>/i,
    /<title\b[^>]*>([\s\S]*?)<\/title>/i
  ], html);

  return title
    .replace(/\s*[-_｜|]\s*中国互联网联合辟谣平台\s*$/u, "")
    .trim();
}

function extractMainHtml(cleanHtml) {
  const candidates = [
    /<article\b[^>]*>([\s\S]*?)<\/article>/i,
    /<main\b[^>]*>([\s\S]*?)<\/main>/i,
    /<body\b[^>]*>([\s\S]*?)<\/body>/i
  ];

  for (const pattern of candidates) {
    const match = cleanHtml.match(pattern);
    if (match?.[1]) return match[1];
  }

  return cleanHtml;
}

function extractParagraphs(mainHtml) {
  const paragraphs = [];
  const paragraphPattern = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = paragraphPattern.exec(mainHtml))) {
    const text = stripTags(match[1]);
    if (!text) continue;
    if (/^(来源|发布时间)[:：]/.test(text)) continue;
    paragraphs.push(text);
  }

  if (paragraphs.length) return paragraphs;

  const fallback = stripTags(mainHtml);
  return fallback ? [fallback] : [];
}

function extractImages(mainHtml, baseUrl) {
  const images = [];
  const imagePattern = /<img\b[^>]*>/gi;
  let match;

  while ((match = imagePattern.exec(mainHtml))) {
    const attrs = parseAttributes(match[0]);
    const src = attrs.src ?? attrs["data-src"] ?? "";
    if (!src) continue;

    try {
      images.push({
        url: new URL(src, baseUrl).href,
        local_path: "",
        alt: attrs.alt ?? "",
        ocr_text: "",
        source_note: "URL 解析得到的原文图片，需人工核对来源。"
      });
    } catch {
      // Ignore malformed image URLs in imported article HTML.
    }
  }

  return images;
}

export function parseArticleHtml(html, options = {}) {
  const url = options.url ?? "";
  const domain = options.domain ?? "";
  const parser = domain.includes("piyao.org.cn") ? "piyao.org.cn" : "generic";
  const cleanHtml = stripNoise(String(html ?? ""));
  const fullText = stripTags(cleanHtml);
  const mainHtml = extractMainHtml(cleanHtml);
  const paragraphs = extractParagraphs(mainHtml);
  const rawText = paragraphs.join("\n").trim();

  if (!rawText) {
    return parseError("parse_failed", "未能从网页中解析出正文。");
  }

  const warnings = [];
  if (rawText.length < 80) {
    warnings.push({
      code: "short_content",
      message: "正文较短，解析结果需要人工重点核对。"
    });
  }

  const title = extractTitle(cleanHtml) || "未识别标题";
  const sourceName = extractSourceName(cleanHtml, fullText, domain);
  const publishedAt = extractPublishedAt(cleanHtml, fullText);
  if (!publishedAt) {
    warnings.push({
      code: "missing_published_at",
      message: "未识别到发布时间，需要人工补充。"
    });
  }

  return {
    ok: true,
    source: {
      url,
      domain,
      source_name: sourceName,
      title,
      published_at: publishedAt,
      raw_text: rawText,
      excerpt: rawText.slice(0, 220),
      images: extractImages(mainHtml, url),
      parser,
      confidence: warnings.length ? "low" : "medium",
      warnings
    }
  };
}
