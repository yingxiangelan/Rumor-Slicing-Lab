function createId() {
  return `case_url_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function buildUrlCaseDraft(source, options = {}) {
  const importedAt = options.imported_at ?? new Date().toISOString();
  const title = source.title || "URL 导入待复核案例";
  const excerpt = source.excerpt || source.raw_text || "该案例由 URL 导入生成，需进行 AI 切片和人工复核。";

  return {
    id: options.id ?? createId(),
    source_status: "pending_review",
    title,
    source_title: title,
    source_material_type: source.raw_text ? "excerpt" : "summary",
    source_material_note: "URL 解析结果是待复核来源材料，正文粒度和发布时间需要人工核对；不能自动作为 verified 结论。",
    source_name: source.source_name || "待人工确认来源",
    source_url: source.url || "",
    published_at: source.published_at || "待人工确认",
    imported_at: importedAt,
    category: "other",
    raw_text: source.raw_text || "",
    images: Array.isArray(source.images) ? source.images : [],
    rumor_claim: "需要 LLM 或人工抽取",
    verdict: "需核实",
    evidence_points: [],
    refutation_logic: [],
    persuasion_tactics: [],
    risk_groups: [],
    correct_statement: "需要 LLM 或人工抽取",
    plain_language_summary: "该案例由 URL 导入生成，需进行 AI 切片和人工复核。",
    card_title: title,
    card_body: excerpt,
    card_style_tags: ["待人工复核"],
    visual_suggestions: [],
    confidence_notes: "URL 解析结果需要人工确认，不能自动作为权威结论。",
    needs_human_review: true,
    review: {
      status: "pending",
      reviewer: "",
      reviewed_at: "",
      notes: "URL 导入案例，需人工核对来源、正文和发布时间。"
    }
  };
}
