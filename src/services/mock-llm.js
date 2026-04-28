import { SLICE_SYSTEM_PROMPT, USER_MATERIAL_TEMPLATE } from "../core/prompts.js";
import { collectCaseOcr } from "./mock-ocr.js";

const sensitivePatterns = [
  /政治/,
  /公共事件争议/,
  /地域冲突/,
  /民族/,
  /宗教/,
  /国际冲突/,
  /个人隐私/,
  /暴力动员/,
  /仇恨攻击/
];

export function shouldSkipSensitiveInput(text = "") {
  const matched = sensitivePatterns.some((pattern) => pattern.test(text));

  if (!matched) {
    return {
      status: "ok",
      needs_human_review: false
    };
  }

  return {
    status: "skipped",
    reason: "内容涉及敏感政治、公共事件争议、地域冲突或个人隐私等范围，超出本项目 MVP 范围。",
    needs_human_review: true
  };
}

export function buildMockPromptInput(caseItem) {
  const ocrText = collectCaseOcr(caseItem).join("\n");

  return {
    system: SLICE_SYSTEM_PROMPT,
    user: USER_MATERIAL_TEMPLATE
      .replace("{{source_name}}", caseItem.source_name)
      .replace("{{source_url}}", caseItem.source_url)
      .replace("{{published_at}}", caseItem.published_at)
      .replace("{{title}}", caseItem.title)
      .replace("{{raw_text}}", caseItem.raw_text)
      .replace("{{ocr_text}}", ocrText || "无")
  };
}

export function createMockSlice(caseItem) {
  const sensitiveCheck = shouldSkipSensitiveInput(`${caseItem.title}\n${caseItem.raw_text}`);

  if (sensitiveCheck.status === "skipped") {
    return sensitiveCheck;
  }

  return {
    status: "mocked",
    is_truth_judgement: false,
    id: caseItem.id,
    rumor_claim: caseItem.rumor_claim,
    verdict: caseItem.verdict,
    evidence_points: caseItem.evidence_points,
    refutation_logic: caseItem.refutation_logic,
    persuasion_tactics: caseItem.persuasion_tactics,
    risk_groups: caseItem.risk_groups,
    correct_statement: caseItem.correct_statement,
    plain_language_summary: caseItem.plain_language_summary,
    card_title: caseItem.card_title,
    card_body: caseItem.card_body,
    card_style_tags: caseItem.card_style_tags,
    visual_suggestions: caseItem.visual_suggestions ?? [],
    ocr_materials: collectCaseOcr(caseItem),
    confidence_notes: `${caseItem.confidence_notes} 本结果是 mock LLM 的结构化转译输出，不是独立真假判断。`,
    needs_human_review: caseItem.needs_human_review
  };
}
