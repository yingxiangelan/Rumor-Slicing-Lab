function clean(value) {
  return String(value ?? "").trim();
}

function compactText(value, maxLength = 120) {
  const text = clean(value).replace(/\s+/g, " ");
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function makeImportId() {
  return `case_imported_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function validateImportedCaseInput(input = {}) {
  const errors = [];

  if (!clean(input.title)) errors.push("标题不能为空");
  if (!clean(input.raw_text)) errors.push("原始正文不能为空");
  if (!clean(input.source_name)) errors.push("来源名称不能为空");
  if (!clean(input.source_url)) errors.push("来源 URL 不能为空");

  return errors;
}

export function buildImportedCase(input = {}, options = {}) {
  const errors = validateImportedCaseInput(input);

  if (errors.length) {
    return { ok: false, errors };
  }

  const title = clean(input.title);
  const rawText = clean(input.raw_text);
  const sourceName = clean(input.source_name);
  const sourceUrl = clean(input.source_url);
  const publishedAt = clean(input.published_at) || "待核验";
  const category = clean(input.category) || "other";
  const ocrText = clean(input.ocr_text);
  const rumorClaim = clean(input.rumor_claim) || "需要人工从导入材料中确认原始说法。";
  const correctStatement = clean(input.correct_statement) || "需要人工根据来源材料确认正确表述。";
  const plainLanguageSummary = correctStatement === "需要人工根据来源材料确认正确表述。"
    ? "该材料已导入，但仍需要人工复核后才能发布。"
    : `来源材料中的正确表述需人工复核：${correctStatement}`;
  const cardTitle = clean(input.card_title) || title || "这条说法需要先核对来源";
  const cardBody = clean(input.card_body) || plainLanguageSummary || "该材料已导入，但仍需要人工复核后才能发布。";
  const sourceExcerpt = compactText(rawText);

  return {
    ok: true,
    caseItem: {
      id: options.id ?? makeImportId(),
      source_status: "pending_review",
      title,
      source_title: title,
      source_material_type: "summary",
      source_material_note: "本地手动导入材料，来源正文粒度需人工确认；不能自动视为完整权威原文。",
      source_name: sourceName,
      source_url: sourceUrl,
      published_at: publishedAt,
      imported_at: options.imported_at ?? new Date().toISOString(),
      category,
      raw_text: rawText,
      images: ocrText ? [
        {
          url: "",
          local_path: "",
          alt: "用户输入 OCR 文本",
          ocr_text: ocrText,
          source_note: "用户输入 OCR 待核对文本，不能直接当作权威结论"
        }
      ] : [],
      rumor_claim: rumorClaim,
      verdict: "需核实",
      evidence_points: [
        {
          claim: "用户导入原文提供了待核对证据片段。",
          source_excerpt: sourceExcerpt,
          source_location: "用户手动导入正文",
          support_level: "weak"
        }
      ],
      refutation_logic: [
        {
          step: 1,
          logic: "该材料来自本地手动导入，必须先核对来源、发布时间和原文证据，不能直接作为权威结论。",
          based_on: "evidence_points[0]"
        },
        {
          step: 2,
          logic: "AI 只把用户输入整理成结构化字段，是否准确需要人工复核。",
          based_on: "confidence_notes"
        }
      ],
      persuasion_tactics: [
        {
          tactic: "其他",
          explanation: "导入阶段暂不自动判定传播话术，仅标记为待人工分析。",
          is_inferred: true
        }
      ],
      risk_groups: [
        {
          group: "需要人工确认",
          reason: "风险人群不能仅凭用户导入材料自动确定。",
          is_inferred: true
        }
      ],
      correct_statement: correctStatement,
      plain_language_summary: plainLanguageSummary,
      card_title: cardTitle,
      card_body: cardBody,
      card_style_tags: ["本地导入", "待人工复核", "克制表达"],
      visual_suggestions: [
        {
          type: "checklist",
          description: "先展示来源、发布时间、证据片段和人工复核状态。"
        }
      ],
      confidence_notes: "本地导入材料，默认需要人工复核。AI 只做结构化转译，不独立判断真假；用户输入和 OCR 文本不能直接当作权威结论。",
      needs_human_review: true,
      review: {
        status: "pending",
        reviewer: "",
        reviewed_at: "",
        notes: "本地导入案例，需人工核对来源 URL、发布时间、正文证据和卡片文案。"
      }
    }
  };
}

export function validatePendingArticleInput(input = {}) {
  const errors = [];

  if (!clean(input.raw_text)) errors.push("请先粘贴需要审查的文章正文。");

  return errors;
}

export function buildPendingArticleCase(input = {}, options = {}) {
  const errors = validatePendingArticleInput(input);

  if (errors.length) {
    return { ok: false, errors };
  }

  const rawText = clean(input.raw_text);
  const title = clean(input.title) || "待审文章";
  const sourceName = clean(input.source_name) || "用户导入待审文章";
  const sourceUrl = clean(input.source_url);
  const sourceExcerpt = compactText(rawText, 180);

  return {
    ok: true,
    caseItem: {
      id: options.id ?? makeImportId().replace("case_imported", "case_user_article"),
      source_status: "pending_review",
      title,
      source_title: title,
      source_material_type: "full_text",
      source_material_note: "用户导入的待审文章，不是权威来源；需要匹配权威材料或人工复核后才能形成结论。",
      source_name: sourceName,
      source_url: sourceUrl,
      published_at: clean(input.published_at) || "待人工确认",
      imported_at: options.imported_at ?? new Date().toISOString(),
      category: clean(input.category) || "other",
      raw_text: rawText,
      images: [],
      rumor_claim: "需要在文章审查中拆分多条可核查主张。",
      verdict: "需核实",
      evidence_points: [],
      refutation_logic: [],
      persuasion_tactics: [],
      risk_groups: [],
      correct_statement: "需要匹配权威来源或人工复核后确认。",
      plain_language_summary: `用户导入了待审文章片段：“${sourceExcerpt}”。系统只能先拆分主张并标注证据状态，不能直接判断真假。`,
      card_title: title,
      card_body: "该文章已进入证据工作台；没有权威证据时不能生成可发布结论。",
      card_style_tags: ["待审文章", "非权威来源", "需人工复核"],
      visual_suggestions: [
        {
          type: "checklist",
          description: "先拆分可核查主张，再逐条核对来源、证据和人工复核状态。"
        }
      ],
      confidence_notes: "用户粘贴内容是待审材料，不是权威结论。AI 只做主张拆解和证据匹配辅助；证据不足时必须标注证据不足或需人工复核，不能生成可发布结论。",
      needs_human_review: true,
      review: {
        status: "pending",
        reviewer: "",
        reviewed_at: "",
        notes: "首页导入的待审文章；需人工核对来源、正文、权威证据和后续审查结果。"
      }
    }
  };
}
