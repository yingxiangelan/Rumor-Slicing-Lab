const allowedStatus = new Set(["ok", "skipped"]);
const allowedImageTypes = new Set([
  "poster",
  "chat_screenshot",
  "article_screenshot",
  "social_post",
  "unknown"
]);
const allowedEvidenceLevels = new Set(["sufficient", "partial", "insufficient", "unsafe"]);
const allowedGrounding = new Set([
  "authoritative_source",
  "article_excerpt",
  "image_visible_text",
  "image_visual_context",
  "user_input",
  "model_inference"
]);

function issue(code, message, path = "") {
  return { code, message, path };
}

function isBlank(value) {
  return String(value ?? "").trim() === "";
}

function requireArray(result, field, errors) {
  if (!Array.isArray(result[field])) {
    errors.push(issue("invalid_type", `${field} must be an array.`, field));
    return false;
  }
  return true;
}

function hasBlockedScope(evidence, scope) {
  return Array.isArray(evidence.blocked_output_scope) && evidence.blocked_output_scope.includes(scope);
}

function validateEvidenceSufficiency(result, errors, warnings) {
  const evidence = result.evidence_sufficiency;

  if (!evidence || typeof evidence !== "object") {
    errors.push(issue("missing_field", "evidence_sufficiency is required.", "evidence_sufficiency"));
    return;
  }

  if (!allowedEvidenceLevels.has(evidence.level)) {
    errors.push(issue(
      "invalid_evidence_level",
      "evidence_sufficiency.level must be sufficient, partial, insufficient, or unsafe.",
      "evidence_sufficiency.level"
    ));
  }

  if (isBlank(evidence.reason)) {
    errors.push(issue("missing_field", "evidence_sufficiency.reason is required.", "evidence_sufficiency.reason"));
  }

  if (!Array.isArray(evidence.allowed_output_scope)) {
    errors.push(issue("invalid_type", "allowed_output_scope must be an array.", "evidence_sufficiency.allowed_output_scope"));
  }

  if (!Array.isArray(evidence.blocked_output_scope)) {
    errors.push(issue("invalid_type", "blocked_output_scope must be an array.", "evidence_sufficiency.blocked_output_scope"));
  }

  if (evidence.level === "insufficient") {
    warnings.push(issue(
      "insufficient_evidence",
      "Only limited extraction or persuasion analysis is allowed; refutation/card generation must remain blocked.",
      "evidence_sufficiency.level"
    ));

    if (!hasBlockedScope(evidence, "generate_refutation") || !hasBlockedScope(evidence, "generate_public_card")) {
      errors.push(issue(
        "insufficient_scope_not_blocked",
        "insufficient evidence must block generate_refutation and generate_public_card.",
        "evidence_sufficiency.blocked_output_scope"
      ));
    }
  }

  if (evidence.level === "partial") {
    warnings.push(issue(
      "partial_evidence",
      "Partial evidence requires conservative output and human confirmation.",
      "evidence_sufficiency.level"
    ));
  }

  if (evidence.level === "unsafe" && result.status !== "skipped") {
    errors.push(issue(
      "unsafe_must_skip",
      "unsafe multimodal input must return status: skipped.",
      "status"
    ));
  }
}

function validateGroundingNotes(result, errors) {
  if (!requireArray(result, "grounding_notes", errors)) return;

  result.grounding_notes.forEach((note, index) => {
    const path = `grounding_notes.${index}`;
    if (isBlank(note?.statement)) {
      errors.push(issue("missing_field", "grounding note statement is required.", `${path}.statement`));
    }

    if (!allowedGrounding.has(note?.grounded_in)) {
      errors.push(issue("invalid_grounding", "grounded_in is not an allowed evidence type.", `${path}.grounded_in`));
    }

    if (typeof note?.is_supported !== "boolean") {
      errors.push(issue("invalid_type", "is_supported must be boolean.", `${path}.is_supported`));
    }

    if (note?.grounded_in === "model_inference" && note?.is_supported === true) {
      errors.push(issue(
        "model_inference_not_evidence",
        "model_inference cannot be marked as supported conclusion evidence.",
        path
      ));
    }
  });
}

function validateClaimSources(result, errors) {
  if (Array.isArray(result.main_claims)) {
    result.main_claims.forEach((claim, index) => {
      if (!["image_visible_text", "user_input", "article_excerpt"].includes(claim?.source)) {
        errors.push(issue(
          "invalid_claim_source",
          "main_claims.source must identify visible text, user input, or article excerpt.",
          `main_claims.${index}.source`
        ));
      }
    });
  }

  if (Array.isArray(result.visual_context)) {
    result.visual_context.forEach((context, index) => {
      if (context?.source !== "image_visual_context") {
        errors.push(issue(
          "invalid_visual_context_source",
          "visual_context.source must be image_visual_context.",
          `visual_context.${index}.source`
        ));
      }
    });
  }
}

export function validateMultimodalResult(result = {}) {
  const errors = [];
  const warnings = [];

  if (!allowedStatus.has(result.status)) {
    errors.push(issue("invalid_status", "status must be ok or skipped.", "status"));
  }

  if (!allowedImageTypes.has(result.image_type)) {
    errors.push(issue("invalid_image_type", "image_type is invalid.", "image_type"));
  }

  for (const field of ["visible_text", "main_claims", "visual_context", "persuasion_tactics"]) {
    requireArray(result, field, errors);
  }

  validateEvidenceSufficiency(result, errors, warnings);
  validateGroundingNotes(result, errors);
  validateClaimSources(result, errors);

  if (typeof result.needs_human_review !== "boolean") {
    errors.push(issue("missing_field", "needs_human_review must exist and be boolean.", "needs_human_review"));
  } else if (result.needs_human_review !== true) {
    errors.push(issue(
      "human_review_required",
      "multimodal analysis must always require human review.",
      "needs_human_review"
    ));
  }

  if (isBlank(result.recommended_next_action)) {
    errors.push(issue("missing_field", "recommended_next_action is required.", "recommended_next_action"));
  }

  if (isBlank(result.confidence_notes)) {
    errors.push(issue("missing_field", "confidence_notes is required.", "confidence_notes"));
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}
