import { getSourceStatusLabel } from "./source-status.js";

export const PNG_EXPORT_SIZE = {
  width: 1080,
  height: 1350
};

const FONT_FAMILY = '"Microsoft YaHei", "PingFang SC", Arial, sans-serif';
const COLORS = {
  page: "#f7f8f5",
  card: "#ffffff",
  ink: "#202224",
  muted: "#626a70",
  line: "#dfe4de",
  teal: "#176f72",
  green: "#4f7b3f",
  blue: "#315f8f",
  amber: "#a96d13",
  softTeal: "#e7f1ef",
  softBlue: "#eef4f8",
  softAmber: "#fff1d8",
  softGray: "#f7f7f4"
};

const TEMPLATE_IDS = {
  MYTH_FACT: "myth_fact",
  EVIDENCE_STACK: "evidence_stack",
  REFUTATION_STEPS: "refutation_steps"
};

function clean(value) {
  return String(value ?? "").trim();
}

function font(size, weight = 400) {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}

function setTextStyle(ctx, size, weight = 400, color = COLORS.ink) {
  ctx.font = font(size, weight);
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
}

function drawRoundRect(ctx, x, y, width, height, radius, fillStyle, strokeStyle = "") {
  const right = x + width;
  const bottom = y + height;

  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(right - radius, y);
  ctx.quadraticCurveTo(right, y, right, y + radius);
  ctx.lineTo(right, bottom - radius);
  ctx.quadraticCurveTo(right, bottom, right - radius, bottom);
  ctx.lineTo(x + radius, bottom);
  ctx.quadraticCurveTo(x, bottom, x, bottom - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();

  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

export function sanitizePngFilename(value) {
  const cleaned = clean(value)
    .replace(/[\\/:*?"<>|#%&{}$!`@+=]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);

  return cleaned || "rumor-card";
}

export function getCardPngFilename(draft) {
  const caseId = sanitizePngFilename(draft.caseId || "case");
  const title = sanitizePngFilename(draft.title || "card");
  return `rumor-card-${caseId}-${title}.png`;
}

export function wrapCanvasText(ctx, text, maxWidth) {
  const paragraphs = clean(text).split(/\n+/).filter(Boolean);
  const source = paragraphs.length ? paragraphs : [""];
  const lines = [];

  for (const paragraph of source) {
    let current = "";
    for (const char of Array.from(paragraph)) {
      const next = `${current}${char}`;
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current);
        current = char;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }

  return lines.length ? lines : [""];
}

function drawWrappedText(ctx, text, x, y, maxWidth, options = {}) {
  const {
    size = 30,
    weight = 400,
    color = COLORS.ink,
    lineHeight = Math.round(size * 1.5),
    maxLines = 4
  } = options;
  setTextStyle(ctx, size, weight, color);
  const allLines = wrapCanvasText(ctx, text, maxWidth);
  const lines = allLines.slice(0, maxLines);

  lines.forEach((line, index) => {
    const suffix = index === maxLines - 1 && allLines.length > maxLines ? "..." : "";
    ctx.fillText(`${line}${suffix}`, x, y + index * lineHeight);
  });

  return y + lines.length * lineHeight;
}

function drawPill(ctx, text, x, y, fillStyle, color = COLORS.teal) {
  setTextStyle(ctx, 24, 700, color);
  const width = Math.min(ctx.measureText(text).width + 36, 520);
  drawRoundRect(ctx, x, y, width, 46, 23, fillStyle);
  ctx.fillText(text, x + 18, y + 9);
  return x + width + 14;
}

function drawLabel(ctx, text, x, y, color = COLORS.muted) {
  setTextStyle(ctx, 24, 800, color);
  ctx.fillText(text, x, y);
}

function drawBlock(ctx, config) {
  const {
    x,
    y,
    width,
    height,
    label,
    text,
    fill = COLORS.softBlue,
    stroke = COLORS.line,
    labelColor = COLORS.blue,
    textColor = COLORS.ink,
    textSize = 32,
    textWeight = 700,
    maxLines = 3
  } = config;

  drawRoundRect(ctx, x, y, width, height, 22, fill, stroke);
  drawLabel(ctx, label, x + 28, y + 24, labelColor);
  drawWrappedText(ctx, text, x + 28, y + 62, width - 56, {
    size: textSize,
    weight: textWeight,
    color: textColor,
    lineHeight: Math.round(textSize * 1.45),
    maxLines
  });
}

function reviewStatusText(draft) {
  return draft.needsHumanReview
    ? "needs_human_review: true / 需要人工确认"
    : "needs_human_review: false / 已复核";
}

function sourceFooterText(draft) {
  return [
    `来源提示：${clean(draft.sourceName)} · ${clean(draft.sourceUrl)} · ${getSourceStatusLabel(draft.sourceStatus)}`,
    `复核状态：${reviewStatusText(draft)}`,
    "本卡片不是 AI 独立判断真假。"
  ];
}

function drawFooter(ctx, draft, width, height, margin) {
  const footerY = height - 214;
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(margin, footerY);
  ctx.lineTo(width - margin, footerY);
  ctx.stroke();

  let y = footerY + 28;
  for (const line of sourceFooterText(draft)) {
    y = drawWrappedText(ctx, line, margin, y, width - margin * 2, {
      size: 24,
      weight: 600,
      color: COLORS.muted,
      lineHeight: 34,
      maxLines: 2
    }) + 2;
  }
}

function drawHeader(ctx, draft, width, margin) {
  const header = draft.auditCardMode
    ? "文章级多主张证据矩阵卡 · 仅包含已通过人工复核主张"
    : "谣言切片实验室 AI · 基于来源材料的结构化转译";
  drawWrappedText(ctx, header, margin, 58, width - margin * 2, {
    size: 26,
    weight: 800,
    color: COLORS.green,
    lineHeight: 36,
    maxLines: 1
  });
  const nextX = drawPill(ctx, getSourceStatusLabel(draft.sourceStatus), margin, 106, COLORS.softTeal);
  drawPill(ctx, reviewStatusText(draft), nextX, 106, draft.needsHumanReview ? COLORS.softAmber : COLORS.softTeal, draft.needsHumanReview ? COLORS.amber : COLORS.teal);
}

function drawTitle(ctx, draft, width, margin) {
  return drawWrappedText(ctx, draft.title, margin, 178, width - margin * 2, {
    size: 54,
    weight: 800,
    color: COLORS.ink,
    lineHeight: 68,
    maxLines: 3
  }) + 24;
}

function evidenceItems(draft) {
  const options = Array.isArray(draft.evidenceOptions) ? draft.evidenceOptions : [];
  const selected = Number.isFinite(draft.evidenceIndex) ? draft.evidenceIndex : 0;
  const items = options.slice(0, 3).map((point, index) => (
    index === selected ? draft.evidenceText : point.source_excerpt
  ));

  return items.length ? items : [draft.evidenceText];
}

function refutationSteps(draft) {
  const steps = Array.isArray(draft.refutationLogic) ? draft.refutationLogic : [];
  return steps.slice(0, 3).map((step) => `${step.logic}（依据：${step.based_on || draft.evidenceText}）`);
}

function drawMythFact(ctx, draft, width, margin, startY) {
  drawBlock(ctx, {
    x: margin,
    y: startY,
    width: width - margin * 2,
    height: 178,
    label: "正确说法",
    text: draft.correctStatement || draft.body,
    fill: COLORS.softTeal,
    stroke: "#c8ded9",
    labelColor: COLORS.teal,
    textColor: COLORS.teal,
    textSize: 36,
    maxLines: 3
  });

  drawBlock(ctx, {
    x: margin,
    y: startY + 204,
    width: width - margin * 2,
    height: 156,
    label: "关键证据",
    text: draft.evidenceText,
    maxLines: 3
  });

  drawBlock(ctx, {
    x: margin,
    y: startY + 386,
    width: width - margin * 2,
    height: 136,
    label: "原始说法 / 待核对说法",
    text: draft.rumorClaim,
    fill: COLORS.softGray,
    labelColor: COLORS.muted,
    textColor: COLORS.muted,
    textSize: 28,
    textWeight: 600,
    maxLines: 2
  });

  drawWrappedText(ctx, draft.body, margin, startY + 552, width - margin * 2, {
    size: 30,
    weight: 500,
    color: COLORS.ink,
    lineHeight: 44,
    maxLines: 4
  });
}

function drawEvidenceStack(ctx, draft, width, margin, startY) {
  drawWrappedText(ctx, draft.body, margin, startY, width - margin * 2, {
    size: 30,
    weight: 500,
    color: COLORS.ink,
    lineHeight: 44,
    maxLines: 3
  });

  drawBlock(ctx, {
    x: margin,
    y: startY + 142,
    width: width - margin * 2,
    height: 136,
    label: draft.auditCardMode ? "已复核证据主张" : "正确说法",
    text: draft.correctStatement,
    fill: COLORS.softTeal,
    stroke: "#c8ded9",
    labelColor: COLORS.teal,
    textColor: COLORS.teal,
    textSize: 32,
    maxLines: 2
  });

  let y = startY + 312;
  evidenceItems(draft).slice(0, 3).forEach((item, index) => {
    drawBlock(ctx, {
      x: margin,
      y,
      width: width - margin * 2,
      height: 126,
      label: draft.auditCardMode ? `已复核主张 ${index + 1}` : `证据 ${index + 1}`,
      text: item,
      maxLines: 2
    });
    y += 148;
  });

  drawBlock(ctx, {
    x: margin,
    y,
    width: width - margin * 2,
    height: 126,
    label: "原始说法 / 待核对说法",
    text: draft.rumorClaim,
    fill: COLORS.softGray,
    labelColor: COLORS.muted,
    textColor: COLORS.muted,
    textSize: 27,
    textWeight: 600,
    maxLines: 2
  });
}

function drawRefutationSteps(ctx, draft, width, margin, startY) {
  drawWrappedText(ctx, draft.body, margin, startY, width - margin * 2, {
    size: 30,
    weight: 500,
    color: COLORS.ink,
    lineHeight: 44,
    maxLines: 3
  });

  let y = startY + 142;
  const steps = refutationSteps(draft);
  const visibleSteps = steps.length ? steps : [draft.evidenceText];
  visibleSteps.slice(0, 3).forEach((step, index) => {
    drawBlock(ctx, {
      x: margin,
      y,
      width: width - margin * 2,
      height: 132,
      label: `步骤 ${index + 1}`,
      text: step,
      maxLines: 2
    });
    y += 154;
  });

  drawBlock(ctx, {
    x: margin,
    y,
    width: width - margin * 2,
    height: 126,
    label: "正确说法",
    text: draft.correctStatement,
    fill: COLORS.softTeal,
    stroke: "#c8ded9",
    labelColor: COLORS.teal,
    textColor: COLORS.teal,
    textSize: 30,
    maxLines: 2
  });

  drawBlock(ctx, {
    x: margin,
    y: y + 148,
    width: width - margin * 2,
    height: 120,
    label: "原始说法 / 待核对说法",
    text: draft.rumorClaim,
    fill: COLORS.softGray,
    labelColor: COLORS.muted,
    textColor: COLORS.muted,
    textSize: 26,
    textWeight: 600,
    maxLines: 2
  });
}

function drawTemplateBody(ctx, draft, width, margin, startY) {
  if (draft.templateId === TEMPLATE_IDS.EVIDENCE_STACK) {
    drawEvidenceStack(ctx, draft, width, margin, startY);
    return;
  }

  if (draft.templateId === TEMPLATE_IDS.REFUTATION_STEPS) {
    drawRefutationSteps(ctx, draft, width, margin, startY);
    return;
  }

  drawMythFact(ctx, draft, width, margin, startY);
}

export function renderCardDraftToCanvas(draft, options = {}) {
  const documentRef = options.document ?? globalThis.document;
  if (!documentRef?.createElement) {
    throw new Error("当前环境不支持浏览器 Canvas API，无法导出 PNG。");
  }

  const width = options.width ?? PNG_EXPORT_SIZE.width;
  const height = options.height ?? PNG_EXPORT_SIZE.height;
  const canvas = options.canvas ?? documentRef.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("无法创建 Canvas 2D 绘图上下文。");
  }

  ctx.fillStyle = COLORS.page;
  ctx.fillRect(0, 0, width, height);
  drawRoundRect(ctx, 32, 32, width - 64, height - 64, 34, COLORS.card, COLORS.line);

  const margin = 86;
  drawHeader(ctx, draft, width, margin);
  const bodyStartY = drawTitle(ctx, draft, width, margin);
  drawTemplateBody(ctx, draft, width, margin, bodyStartY);
  drawFooter(ctx, draft, width, height, margin);

  return canvas;
}

export function downloadCanvasAsPng(canvas, filename, options = {}) {
  const documentRef = options.document ?? globalThis.document;
  const URLRef = options.URL ?? globalThis.URL;
  if (!documentRef?.createElement) {
    return Promise.reject(new Error("当前环境不支持浏览器下载。"));
  }

  const triggerDownload = (href, revoke) => {
    const link = documentRef.createElement("a");
    link.href = href;
    link.download = filename;
    link.rel = "noopener";
    documentRef.body?.appendChild(link);
    link.click();
    link.remove();
    if (revoke) revoke();
    return { filename };
  };

  if (typeof canvas.toBlob === "function" && URLRef?.createObjectURL) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("PNG 生成失败。"));
          return;
        }
        const url = URLRef.createObjectURL(blob);
        resolve(triggerDownload(url, () => URLRef.revokeObjectURL(url)));
      }, "image/png");
    });
  }

  if (typeof canvas.toDataURL === "function") {
    return Promise.resolve(triggerDownload(canvas.toDataURL("image/png")));
  }

  return Promise.reject(new Error("Canvas 不支持 PNG 导出。"));
}

export async function exportCardDraftToPng(draft, options = {}) {
  const canvas = renderCardDraftToCanvas(draft, options);
  const filename = options.filename ?? getCardPngFilename(draft);
  return downloadCanvasAsPng(canvas, filename, options);
}
