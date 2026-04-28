import {
  MULTIMODAL_SYSTEM_PROMPT,
  MULTIMODAL_USER_TEMPLATE
} from "../../src/core/multimodal-prompts.js";

function clean(value, maxLength = 1200) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export function buildMultimodalPrompt(input = {}) {
  const context = input.context ?? {};
  const values = {
    image_description_or_attachment: "[inline image data omitted from prompt log]",
    ocr_text: clean(context.ocr_text),
    source_name: clean(context.source_name),
    source_url: clean(context.source_url),
    published_at: clean(context.published_at),
    title: clean(context.title),
    article_excerpt: clean(context.article_excerpt, 3000)
  };

  const user = MULTIMODAL_USER_TEMPLATE.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? "");
  return {
    system: MULTIMODAL_SYSTEM_PROMPT,
    user
  };
}

function hasAuthoritativeContext(context = {}) {
  return Boolean(
    clean(context.source_name) &&
    clean(context.source_url) &&
    clean(context.published_at) &&
    clean(context.article_excerpt)
  );
}

export async function runMockMultimodalProvider(input = {}) {
  const context = input.context ?? {};
  const prompt = buildMultimodalPrompt(input);
  const hasSource = hasAuthoritativeContext(context);
  const level = hasSource ? "partial" : "insufficient";
  const allowed = hasSource
    ? ["extract_visible_text", "summarize_claim", "analyze_persuasion_tactics", "generate_refutation"]
    : ["extract_visible_text", "summarize_claim", "analyze_persuasion_tactics"];
  const blocked = hasSource
    ? ["generate_public_card"]
    : ["generate_refutation", "generate_public_card"];
  const visibleText = clean(context.ocr_text) || "图片中可见文字需要人工核对。";

  const parsedResult = {
    status: "ok",
    image_type: "unknown",
    visible_text: [visibleText],
    main_claims: [{
      claim: visibleText,
      source: "image_visible_text",
      confidence: clean(context.ocr_text) ? "medium" : "low"
    }],
    visual_context: [{
      observation: "mock provider 不分析真实视觉细节，只保留为待核对图片材料。",
      source: "image_visual_context",
      is_inferred: false
    }],
    persuasion_tactics: [{
      tactic: "诱导转发",
      evidence: visibleText,
      source: "image_visible_text",
      is_inferred: true
    }],
    evidence_sufficiency: {
      level,
      reason: hasSource
        ? "已提供来源上下文，但 mock 多模态结果仍需人工核对原文证据。"
        : "只有图片或 OCR 待核对材料，没有权威来源支撑。",
      allowed_output_scope: allowed,
      blocked_output_scope: blocked
    },
    grounding_notes: [{
      statement: "原始说法来自图片可见文字或 OCR 待核对文本。",
      grounded_in: "image_visible_text",
      is_supported: true
    }, {
      statement: hasSource
        ? "后续反驳必须回到已导入权威来源材料。"
        : "当前没有权威来源，不能生成结论型反驳。",
      grounded_in: hasSource ? "article_excerpt" : "user_input",
      is_supported: hasSource
    }],
    recommended_next_action: hasSource ? "run_slice_with_source" : "import_authoritative_source",
    needs_human_review: true,
    confidence_notes: "mock 多模态分析只用于演示链路；图片/OCR 不能作为权威结论。"
  };

  return {
    ok: true,
    provider: "mock",
    model: "mock",
    prompt,
    rawModelOutput: JSON.stringify(parsedResult, null, 2),
    parsedResult
  };
}
