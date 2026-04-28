export function extractMockOcrText(image = {}) {
  const text = image.ocr_text?.trim();

  if (!text) {
    return "OCR 待核对材料：暂无图片文字。不能直接当作权威结论。";
  }

  return `OCR 待核对材料：${text}。该内容不能直接当作权威结论，需要与来源原文或人工校验结果比对。`;
}

export function collectCaseOcr(caseItem) {
  return (caseItem.images ?? []).map(extractMockOcrText);
}
